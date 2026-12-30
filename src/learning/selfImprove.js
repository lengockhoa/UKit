// selfImprove.js — the automatic collect → learn → apply cycle (3.3.0).
//
// One bounded pass that turns what hooks already record into memory,
// diagnostics, tuning, and the flight recorder — no human command needed.
// Triggered detached by `.claude/ukit/runtime/self-improve-trigger.mjs` from
// Claude SessionEnd, omp session_stop, and route-task.mjs (the Codex helper
// path), and runnable by hand via `ukit self-improve`.
//
// Steps (each isolated: one failing step never skips the others):
//   1. episodes   — backfill an episode record for every idle exec-ledger
//   2. diagnostics — failure patterns, feedback events, skill accuracy
//   3. vmShadow   — when decisionRuntime.vm stage ≥ 'shadow', one shadow-run
//                   per reference plan via the agent-VM driver (D-04); off →
//                   skipped, any failure → status 'error', never throws
//   4. tuning     — compute suggestions; applyMode 'auto' applies them as
//                   clamped one-step changes in learning/tuned.json, with a
//                   per-key cooldown so one noisy window cannot ratchet a
//                   value across its whole range
//   5. proposals  — repeated failure patterns become PENDING memory
//                   candidates (rules still need `ukit memory approve`)
//   6. telemetry  — ingest stored hook/ledger telemetry, flush, refresh the
//                   support view
//   7. codeProposals — eligible mined patterns become AUTO-<seq> handoff task
//                      files (docs/AI_HANDOFF/tasks/); whitelist fix classes
//                      only, ≤3/pass, signature-deduped, denylisted targets
//                      skipped. Proposals are task FILES — self-improve never
//                      writes code or commits (SELF_IMPROVE_CODE_LANE plan)
//
// Guards: `.ukit/storage/learning/self-improve.json` stamp rate-limits the
// pass (minIntervalMs, default 10 min) and a file lock keeps two triggers from
// overlapping. Never throws.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectRuntimeConfig, resolveDecisionRuntimeStage } from '../core/runtimeConfig.js';
import { parseHostJson, withFileLock } from '../core/fileOps.js';
import { detectProjectContext } from '../context/detectProjectContext.js';
import { buildUserPaths } from '../core/userPaths.js';
import { backfillEpisodes } from '../core/memory/episodes.js';
import { mineFailurePatterns } from '../diagnostics/failurePatterns.js';
import { collectFeedbackEvents } from '../diagnostics/feedbackEvents.js';
import { collectSkillAccuracy } from '../diagnostics/skillAccuracy.js';
import { computeTuningSuggestions } from './tuning.js';
import { proposeFromPatterns } from './patternProposals.js';
import { createLessonClient, resolveLessonStage } from './lessonClass.js';
import { proposeCodeFixTasks } from './codeProposals.js';
import {
  TUNABLE_KEYS,
  clampTunable,
  readTunedDocument,
  resolveApplyMode,
  writeTunedDocument,
} from './tunedOverlay.js';

export const STAMP_REL = path.join('.ukit', 'storage', 'learning', 'self-improve.json');
export const DEFAULT_MIN_INTERVAL_MS = 10 * 60 * 1000;
// A tuned key moves at most one step per cooldown window.
export const TUNING_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const TELEMETRY_DEADLINE_MS = 30_000;
const FLUSH_DEADLINE_MS = 10_000;

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function writeJsonAtomic(filePath, value) {
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
    await fs.rename(tmp, filePath);
    return null;
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    return error?.message ?? String(error);
  }
}

// W3-F3: read the user-level config layer raw so its tuning opt-out can
// override project config (resolveApplyMode treats user 'manual'|'off'|disabled
// as the more restrictive mode that wins).
async function readUserRawConfig(homeDir) {
  const configPath = buildUserPaths({ homeDir }).configPath;
  try {
    return parseHostJson(await fs.readFile(configPath, 'utf8'));
  } catch {
    return null;
  }
}

async function stepRun(name, fn) {
  try {
    return { name, ...(await fn()) };
  } catch (error) {
    return { name, status: 'failed', reason: error?.message ?? String(error) };
  }
}

// Applies tuning suggestions to the overlay. Pure over its inputs apart from
// the overlay write, so it is testable without the rest of the cycle.
export async function applyTuning(projectRoot, suggestions, { now = Date.now() } = {}) {
  const doc = (await readTunedDocument(projectRoot))
    ?? { overrides: {}, lastAppliedAt: {}, history: [] };
  const applied = [];
  for (const suggestion of Array.isArray(suggestions) ? suggestions : []) {
    const key = suggestion?.target;
    if (!TUNABLE_KEYS[key]) continue;
    const last = Number(doc.lastAppliedAt[key]);
    // a stamp from the future (clock skew, hand-edit) is stale: it would otherwise hold the key forever
    if (Number.isFinite(last) && last <= now && now - last < TUNING_COOLDOWN_MS) continue;
    const value = clampTunable(key, suggestion.suggested);
    if (value === null || doc.overrides[key] === value) continue;
    const from = doc.overrides[key] ?? suggestion.current ?? null;
    doc.overrides[key] = value;
    doc.lastAppliedAt[key] = now;
    doc.history.push({
      at: new Date(now).toISOString(),
      key,
      from,
      to: value,
      reason: suggestion?.evidence?.reason ?? null,
    });
    applied.push({ key, from, to: value });
  }
  if (applied.length > 0) {
    doc.history = doc.history.slice(-50);
    await writeTunedDocument(projectRoot, doc);
  }
  return applied;
}

async function collectTelemetry(projectRoot, config) {
  const { resolveStage } = await import('../core/observability/emit/config.js');
  if (resolveStage(config) === 'off') return { status: 'skipped', reason: 'stage_off' };
  const { getRecorder, segmentsRoot } = await import('../core/observability/emit/lifecycle.js');
  const { ingestStoredTelemetry } = await import('../core/observability/adapters/ingest.js');
  const { maybeRefreshSupport } = await import('../core/observability/support/schedule.js');
  await fs.mkdir(segmentsRoot(projectRoot), { recursive: true });
  const recorder = getRecorder({ projectRoot, config });
  const store = () => recorder.flush({ deadlineMs: FLUSH_DEADLINE_MS });
  const ingest = await ingestStoredTelemetry({ projectRoot, recorder, deadlineMs: TELEMETRY_DEADLINE_MS, flush: store });
  const flush = ingest?.flush ?? (await store());
  const support = await maybeRefreshSupport({ projectRoot, config, recorder });
  const emitted = Object.values(ingest?.coverage ?? {})
    .reduce((sum, cov) => sum + (Number(cov?.emitted) || 0), 0);
  return {
    status: ingest?.ok === true ? ingest.status : 'failed',
    emitted,
    written: flush?.written ?? 0,
    support: support?.status ?? 'unknown',
  };
}

/**
 * Run one self-improve pass.
 * @param {string} projectRoot
 * @param {{ force?: boolean, homeDir?: string, now?: number, minIntervalMs?: number,
 *   runShadowPlan?: Function, codeProposalsOpts?: { dryRun?: boolean } }} [opts] —
 *   runShadowPlan overrides the agentRuntime shadow-run driver (tests); absent →
 *   dynamic import of agentRuntime/shadowRun.js (import failure → vmShadow step
 *   'error'). codeProposalsOpts.dryRun:false lets the codeProposals step write
 *   AUTO task files; anything else keeps it dry-run.
 * @returns {Promise<{status: 'ran'|'skipped', reason?: string, steps?: object[]}>}
 */
export async function runSelfImprove(projectRoot, {
  force = false,
  homeDir = os.homedir(),
  now = Date.now(),
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  runShadowPlan,
  codeProposalsOpts,
  dryRun = false,
} = {}) {
  const root = path.resolve(projectRoot);
  const stampPath = path.join(root, STAMP_REL);
  try {
    const { config, rawConfig } = await inspectRuntimeConfig(root, { homeDir });
    if (config?.learning?.selfImprove?.enabled === false) {
      return { status: 'skipped', reason: 'disabled' };
    }
    const stamp = await readJson(stampPath);
    const lastRunAt = Date.parse(stamp?.lastRunAt ?? '');
    // W3-F5: a future lastRunAt (clock skew, hand-edit) would keep
    // `now - lastRunAt` negative forever — treat it as stale so the pass
    // re-stamps the clock-corrected value.
    const stampIsFuture = Number.isFinite(lastRunAt) && lastRunAt > now;
    if (!force && Number.isFinite(lastRunAt) && !stampIsFuture && now - lastRunAt < minIntervalMs) {
      return { status: 'skipped', reason: 'min_interval' };
    }

    const outcome = await withFileLock(stampPath, async () => {
      const steps = [];
      // --dry-run only lists the code proposals; every other step writes (episodes, caches, tuning, evidence), so none runs.
      const step = (name, fn) => (dryRun && name !== 'codeProposals'
        ? { name, status: 'skipped', reason: 'dry-run' }
        : stepRun(name, fn));
      steps.push(await step('episodes', async () => {
        const res = await backfillEpisodes(root, { config, homeDir, now });
        return { status: res.reason ? 'skipped' : 'ok', ...res };
      }));
      steps.push(await step('diagnostics', async () => {
        const patterns = await mineFailurePatterns(root);
        const feedback = await collectFeedbackEvents(root);
        const skills = await collectSkillAccuracy(root);
        return {
          status: 'ok',
          patterns: Array.isArray(patterns?.patterns) ? patterns.patterns.length : 0,
          feedbackEvents: Array.isArray(feedback?.events) ? feedback.events.length : 0,
          skills: Object.keys(skills?.skills ?? {}).length,
        };
      }));
      steps.push(await step('vmShadow', async () => {
        if (resolveDecisionRuntimeStage(config, 'vm') === 'off') {
          return { status: 'skipped', reason: 'stage_off' };
        }
        try {
          const runner = runShadowPlan
            ?? (await import('../core/agentRuntime/shadowRun.js')).runShadowPlan;
          const { listPlanIds } = await import('../core/agentRuntime/planLibrary.js');
          const runs = [];
          for (const planId of listPlanIds()) {
            let res;
            try {
              res = await runner(planId, { projectRoot: root, config });
            } catch (error) {
              res = { ok: false, code: 'driver_threw', reason: error?.message ?? String(error) };
            }
            runs.push({
              planId,
              ok: res?.ok === true,
              code: res?.code ?? null,
              transitions: Array.isArray(res?.transitions) ? res.transitions.length : 0,
              wallMs: res?.wallMs ?? null,
              irHash: res?.irHash ?? null,
            });
          }
          const failed = runs.filter((r) => !r.ok).length;
          return {
            status: failed === 0 ? 'ok' : 'error',
            ran: runs.length - failed,
            failed,
            runs,
          };
        } catch (error) {
          // Driver not built yet or plansDir unreadable: report, never throw.
          return { status: 'error', reason: error?.message ?? String(error) };
        }
      }));
      steps.push(await step('tuning', async () => {
        const result = await computeTuningSuggestions(root);
        const mode = resolveApplyMode(rawConfig ?? {}, await readUserRawConfig(homeDir));
        const applied = mode === 'auto' ? await applyTuning(root, result.suggestions, { now }) : [];
        return { status: 'ok', mode, suggestions: result.suggestions.length, applied };
      }));
      steps.push(await step('proposals', async () => {
        const projectId = (await detectProjectContext(root, { homeDir })).project.name;
        const minCount = Number(config?.learning?.proposals?.minCount) || undefined;
        // Session end is an allowed call site for the decision plane. The stage
        // comes from decisionPlane.families.learn (inherits the plane default);
        // stage off or an unreachable provider leaves the rule result.
        const stage = resolveLessonStage(config);
        const client = createLessonClient({ config, projectRoot: root, homeDir });
        const res = await proposeFromPatterns(root, projectId, { minCount, dryRun: false, client, stage });
        return {
          status: res.error ? 'failed' : 'ok',
          proposed: res.proposed.filter((p) => p.status === 'proposed').length,
          ...(res.decision && res.decision.stage !== 'off'
            ? { decision: { asked: res.decision.asked, answered: res.decision.answered, changed: res.decision.changed } }
            : {}),
          reason: res.error,
        };
      }));

      steps.push(await step('telemetry', () => collectTelemetry(root, config)));
      steps.push(await step('codeProposals', async () => {
        if (config?.learning?.selfImprove?.codeProposals === false) {
          return { status: 'skipped', reason: 'disabled' };
        }
        const res = await proposeCodeFixTasks(root, { dryRun: codeProposalsOpts?.dryRun !== false });
        return {
          status: res.error ? 'failed' : 'ok',
          created: res.created,
          results: res.results,
          reason: res.error,
        };
      }));

      const stampError = dryRun ? null : await writeJsonAtomic(stampPath, {
        lastRunAt: new Date(now).toISOString(),
        steps,
      });
      // W3-F7: surface the failure — a swallowed stamp write leaves lastRunAt
      // stale and the next trigger re-runs the full pass invisibly.
      if (stampError !== null) {
        steps.push({ name: 'stamp', status: 'failed', reason: stampError });
      }
      return steps;
    }, { maxWaitMs: 500 });

    if (outcome === undefined) return { status: 'skipped', reason: 'locked' };
    return { status: 'ran', steps: outcome };
  } catch (error) {
    return { status: 'skipped', reason: error?.message ?? String(error) };
  }
}
