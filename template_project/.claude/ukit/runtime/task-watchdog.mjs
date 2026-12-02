#!/usr/bin/env node
/**
 * task-watchdog.mjs — wall-clock watchdog runtime for handoff tasks.
 *
 * Self-contained runtime module. No imports from `src/`; the one allowed sibling
 * import is the shared hook async-lock runtime (TASK-028, `./async-lock.mjs`) —
 * since TASK-024, every state mutation is a lock-scoped read-modify-write through
 * it, because atomic temp+rename alone still loses updates when two concurrent
 * Stop hooks read-modify-write the same counters (last-writer-wins). The lock's
 * budget-capped, never-callback-unlocked design keeps the mutation inside the
 * hook deadline: an expired acquisition budget is a typed fail-open outcome, and
 * nothing is ever written unlocked.
 *
 * Exports:
 *   DEFAULT_CONFIG                — fail-open defaults; identical to the
 *                                   `handoff.taskBudgets` / `handoff.milestoneIntervalMin`
 *                                   keys seeded into template_project/ukit/storage/config.json.
 *   parseTaskFile(markdown)       — minimal twin of src/core/taskProgressGuard's
 *                                   parser; reads id, status, size, lastProgressIso.
 *   evaluateBudgets(...)          — per in_progress task returns
 *                                   { id, phase: 'ok'|'soft'|'hard', elapsedMin, lastGreenMin }.
 *                                   elapsed = now - state[id].firstSeen; Progress
 *                                   appends do NOT reset the clock.
 *   loadConfig(configPath)        — deep-merges .ukit/storage/config.json's
 *                                   `handoff` key over DEFAULT_CONFIG; any read/parse
 *                                   error → DEFAULT_CONFIG (fail-open).
 *   readState(statePath) / writeState(statePath, value) —
 *                                   `.ukit/storage/cache/task-watchdog/state.json`,
 *                                   shape { firstSeen, hardBlocks }; any I/O error
 *                                   → treat as empty, never throw. writeState is
 *                                   the low-level persist helper — call it only
 *                                   from inside mutateWatchdogState (or tests).
 *   mutateWatchdogState(statePath, updater, {signal, deadlineMs}) —
 *                                   the ONLY way to mutate state: one lock-scoped
 *                                   read → updater → write. Committed state, or a
 *                                   typed `lock-timeout` outcome with no mutation.
 *   evaluateStopWatchdog({...})   — TASK-025: the Stop-branch evaluation extracted
 *                                   from task-watchdog.sh's heredoc. Returns a
 *                                   normalized { kind, reason?, systemMessage? }
 *                                   result for the stop coordinator, which merges
 *                                   it with the completion gate's decision and
 *                                   emits at most one Stop decision.
 *
 * The hard clock does not reset on Progress appends on purpose: trickling entries
 * every 4 minutes must not buy an unlimited task. The newest Progress timestamp is
 * used only to name the last-green milestone in user-facing messages.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { withAsyncLock } from './async-lock.mjs';

// ─── Defaults ─────────────────────────────────────────────────────────────
export const DEFAULT_CONFIG = Object.freeze({
  taskBudgets: {
    S: { softMin: 8, hardMin: 15 },
    M: { softMin: 15, hardMin: 30 },
    L: { softMin: 25, hardMin: 45 },
    hardPolicy: 'split',
  },
  milestoneIntervalMin: 5,
});

// Cap on consecutive hard-trip emissions before degrading to advisory —
// after the third evaluation the hook stops blocking and the run is allowed
// to end so the orchestrator can hand back to the user. An honest failure of
// enforcement is better than a wedged pipeline.
export const HARD_BLOCK_CAP = 2;

// ─── Helpers ──────────────────────────────────────────────────────────────
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepFreeze(value) {
  if (!isPlainObject(value)) return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function mergeBudgets(into, from) {
  if (!isPlainObject(from)) return into;
  for (const [size, bucket] of Object.entries(from)) {
    if (!isPlainObject(bucket)) continue;
    const prev = isPlainObject(into[size]) ? into[size] : {};
    into[size] = { ...prev, ...bucket };
  }
  return into;
}

// ─── Config ───────────────────────────────────────────────────────────────
export async function loadConfig(configPath) {
  const fallback = deepFreeze(JSON.parse(JSON.stringify(DEFAULT_CONFIG)));
  if (!configPath) return fallback;
  let raw;
  try {
    raw = await fs.readFile(configPath, 'utf8');
  } catch {
    return fallback;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fallback;
  }
  const handoff = parsed?.handoff;
  if (!isPlainObject(handoff)) return fallback;

  const merged = {
    taskBudgets: {},
    hardPolicy: typeof handoff.taskBudgets?.hardPolicy === 'string'
      ? handoff.taskBudgets.hardPolicy
      : DEFAULT_CONFIG.taskBudgets.hardPolicy,
    milestoneIntervalMin: Number.isFinite(handoff.milestoneIntervalMin)
      ? handoff.milestoneIntervalMin
      : DEFAULT_CONFIG.milestoneIntervalMin,
  };
  mergeBudgets(merged.taskBudgets, DEFAULT_CONFIG.taskBudgets);
  mergeBudgets(merged.taskBudgets, handoff.taskBudgets);

  // Keep the legacy key visible (matches the seeded config.json shape).
  merged.taskBudgets.hardPolicy = merged.hardPolicy;
  return deepFreeze(merged);
}

// ─── State ────────────────────────────────────────────────────────────────
const EMPTY_STATE = Object.freeze({ firstSeen: Object.freeze({}), hardBlocks: Object.freeze({}) });

export async function readState(statePath) {
  if (!statePath) return { firstSeen: {}, hardBlocks: {} };
  try {
    const raw = await fs.readFile(statePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      firstSeen: isPlainObject(parsed?.firstSeen) ? { ...parsed.firstSeen } : {},
      hardBlocks: isPlainObject(parsed?.hardBlocks) ? { ...parsed.hardBlocks } : {},
      // Cycle stamp (stale-state across cycles): surfaced so the evaluator can
      // detect anchors left by a PREVIOUS cycle on a reused task id.
      ...(typeof parsed?.cycle === 'string' ? { cycle: parsed.cycle } : {}),
    };
  } catch {
    return { firstSeen: {}, hardBlocks: {} };
  }
}

export async function writeState(statePath, value) {
  if (!statePath) return;
  let tempPath = null;
  try {
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    // temp + rename to avoid leaving a half-written state file if the hook is killed.
    tempPath = `${statePath}.${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`;
    await fs.writeFile(tempPath, `${JSON.stringify(value, null, 1)}\n`, 'utf8');
    await fs.rename(tempPath, statePath);
    tempPath = null; // renamed into place — nothing left to clean up
  } catch {
    // Fail-open: never throw from state writes.
  } finally {
    if (tempPath) {
      // TASK-024: a failed write/rename must not leak its temp file.
      try {
        await fs.rm(tempPath, { force: true });
      } catch {}
    }
  }
}

/**
 * Lock-scoped read-modify-write of the watchdog state file (TASK-024). The ONLY
 * sanctioned way to mutate state: read → updater → write all happen inside one
 * `withAsyncLock` acquisition, so concurrent Stop hooks can never lose each
 * other's firstSeen anchors or hard-block counts to last-writer-wins.
 *
 * The updater receives the freshly read state and mutates it in place (matching
 * the existing ensureFirstSeen / bumpHardBlocks helpers); its return value is
 * ignored and the mutated state is what gets persisted. An expired acquisition
 * budget or an aborted signal is a typed fail-open outcome: the updater NEVER
 * runs unlocked and nothing is written — the caller picks the policy.
 *
 * @param {string} statePath - state file to mutate (lock lives beside it)
 * @param {(state: { firstSeen: Record<string, number>, hardBlocks: Record<string, number> }) => (void | Promise<void>)} updater
 * @param {{ signal?: AbortSignal, deadlineMs?: number }} [options]
 * @returns {Promise<{ ok: true, state: * } | { ok: false, reason: 'lock-timeout' | 'aborted', waitedMs: number }>}
 *   committed state, or the typed no-mutation outcome
 */
export async function mutateWatchdogState(statePath, updater, { signal, deadlineMs } = {}) {
  if (typeof statePath !== 'string' || !statePath) {
    throw new TypeError('mutateWatchdogState(statePath, updater, options) requires a state path');
  }
  if (typeof updater !== 'function') {
    throw new TypeError('mutateWatchdogState(statePath, updater, options) requires an updater function');
  }
  const outcome = await withAsyncLock(statePath, { signal, deadlineMs }, async () => {
    const state = await readState(statePath);
    await updater(state);
    await writeState(statePath, state);
    return state;
  });
  if (outcome.ok) {
    return { ok: true, state: outcome.value };
  }
  // 'busy' (acquisition budget expired) is what the watchdog interface names a
  // lock-timeout; 'aborted' passes through unchanged. Either way nothing ran.
  return outcome.reason === 'aborted'
    ? { ok: false, reason: 'aborted', waitedMs: outcome.waitedMs }
    : { ok: false, reason: 'lock-timeout', waitedMs: outcome.waitedMs };
}

// ─── Task parser ──────────────────────────────────────────────────────────
const TASK_ID_REGEX = /^#\s+TASK-((?:C\d+-)?[0-9]+[A-Za-z0-9._-]*)\b/m;
const STATUS_REGEX = /^-\s*Status:\s*`?([A-Za-z_-]+)`?/m;
const SIZE_REGEX = /^-\s*Size:\s*`?([SMLsml])`?/m;

// Progress entries follow the format fixed by src/core/taskProgressGuard.js:
//   - <ISO-8601> · milestone: <name> · ...
const PROGRESS_ENTRY_REGEX = /^-\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:[+-]\d{2}:?\d{2}|Z)?)\s+·/gm;

export function parseTaskFile(markdown) {
  if (typeof markdown !== 'string') {
    return { id: null, status: null, size: null, lastProgressIso: null };
  }
  const idMatch = markdown.match(TASK_ID_REGEX);
  const statusMatch = markdown.match(STATUS_REGEX);
  const sizeMatch = markdown.match(SIZE_REGEX);
  let lastProgressIso = null;
  PROGRESS_ENTRY_REGEX.lastIndex = 0;
  for (const m of markdown.matchAll(PROGRESS_ENTRY_REGEX)) {
    const candidate = m[1];
    if (!lastProgressIso) { lastProgressIso = candidate; continue; }
    // Compare instants: entries may carry different UTC offsets, so string order is wrong.
    const a = Date.parse(candidate);
    const b = Date.parse(lastProgressIso);
    if (Number.isFinite(a) && Number.isFinite(b) ? a > b : candidate > lastProgressIso) lastProgressIso = candidate;
  }
  return {
    id: idMatch ? `TASK-${idMatch[1]}` : null,
    status: statusMatch ? statusMatch[1].toLowerCase().replace(/-/g, '_') : null,
    size: sizeMatch ? sizeMatch[1].toUpperCase() : null,
    lastProgressIso,
  };
}

function parseIsoToMs(iso) {
  if (typeof iso !== 'string') return NaN;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : NaN;
}

// ─── Discovery ────────────────────────────────────────────────────────────
export async function listInProgressTasks(projectRoot) {
  const tasksDir = path.join(projectRoot, 'docs', 'AI_HANDOFF', 'tasks');
  let entries;
  try {
    entries = await fs.readdir(tasksDir);
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!/^TASK-.*\.md$/i.test(entry)) continue;
    let text;
    try {
      text = await fs.readFile(path.join(tasksDir, entry), 'utf8');
    } catch {
      continue;
    }
    const parsed = parseTaskFile(text);
    if (!parsed.id) continue;
    if (parsed.status !== 'in_progress') continue;
    if (!['S', 'M', 'L'].includes(parsed.size)) parsed.size = 'M';
    out.push(parsed);
  }
  return out;
}

// ─── Budget evaluation ────────────────────────────────────────────────────
function bucketFor(size, config) {
  const key = ['S', 'M', 'L'].includes(size) ? size : 'M';
  const budgets = config?.taskBudgets || DEFAULT_CONFIG.taskBudgets;
  return budgets[key] || DEFAULT_CONFIG.taskBudgets[key];
}

/**
 * Evaluate every in_progress task against its wall-clock budget.
 *
 * `state` carries `firstSeen[id]` (epochMs) and `hardBlocks[id]` (count).
 * The hard clock does NOT reset on Progress appends — that would let a task
 * trickle entries every 4 minutes and never trip. Progress is used only to
 * name the last-green milestone in user-facing messages.
 */
export function evaluateBudgets({ tasks = [], state = {}, now, config = DEFAULT_CONFIG } = {}) {
  const out = [];
  for (const task of tasks) {
    const id = task.id;
    const bucket = bucketFor(task.size, config);
    const softMin = Number(bucket?.softMin) || 0;
    const hardMin = Number(bucket?.hardMin) || 0;
    const firstSeen = Number(state?.firstSeen?.[id]) || now;
    const elapsedMs = Math.max(0, now - firstSeen);
    const elapsedMin = elapsedMs / 60_000;
    let phase = 'ok';
    if (elapsedMin > hardMin) phase = 'hard';
    else if (elapsedMin >= softMin) phase = 'soft';
    let lastGreenMin = null;
    if (task.lastProgressIso) {
      const ms = parseIsoToMs(task.lastProgressIso);
      if (Number.isFinite(ms)) lastGreenMin = Math.max(0, (now - ms) / 60_000);
    }
    out.push({ id, phase, elapsedMin, lastGreenMin, size: task.size, softMin, hardMin });
  }
  return out;
}

// ─── Hook-driver helpers ──────────────────────────────────────────────────
export function describeSoft(result, id) {
  return [
    `[ukit-watchdog] ${id} is in its soft overrun window (elapsed ${result.elapsedMin.toFixed(1)}min; budget ${result.softMin}/${result.hardMin}min).`,
    `Checkpoint a milestone now via \`## Progress\` and split the remaining Acceptance Criteria into ${id}-b before crossing hardMin.`,
  ].join(' ');
}

// Hard-phase advisory for advisory-only contexts (PostToolUse, degraded paths):
// same split instruction as the split-policy Stop block, but never a decision.
export function describeHardAdvisory(result, id) {
  return [
    `[ukit-watchdog] ${id} has crossed its hard budget (elapsed ${result.elapsedMin.toFixed(1)}min > hardMin ${result.hardMin}min).`,
    `Checkpoint a milestone via \`## Progress\` and split the remaining Acceptance Criteria into ${id}-b now.`,
  ].join(' ');
}

export function describeSplitReason({ id, result, hardBlocks, lastGreen }) {
  const lastGreenLine = lastGreen?.iso
    ? `last-green: ${lastGreen.iso} (${lastGreen.label || 'milestone'})`
    : `last-green: none recorded`;
  return [
    `UKit watchdog: ${id} crossed its hard budget (elapsed ${result.elapsedMin.toFixed(1)}min > hardMin ${result.hardMin}min).`,
    `Hard-trip count for this task: ${hardBlocks}/${HARD_BLOCK_CAP}.`,
    `Action: split the remaining Acceptance Criteria into ${id}-b right now and continue from ${lastGreenLine}.`,
    `Do not extend or skip — create ${id}-b carrying the unresolved Acceptance Criteria, run TDD there, and report status when both halves are green.`,
  ].join(' ');
}

export function describePause({ id, result }) {
  return [
    `[ukit-watchdog] ${id} crossed its hard budget (elapsed ${result.elapsedMin.toFixed(1)}min > hardMin ${result.hardMin}min) but hardPolicy="pause".`,
    `STOP and hand back to the user — do not auto-split.`,
  ].join(' ');
}

export function describeDegraded({ id, hardBlocks }) {
  return [
    `[ukit-watchdog] ${id} has tripped its hard budget ${hardBlocks} times already; degrading to advisory so the orchestrator is not wedged.`,
    `Hand back to the user now with the running progress, last green, and a concrete blocker.`,
  ].join(' ');
}

// ─── State bookkeeping ────────────────────────────────────────────────────
export async function ensureFirstSeen(state, id, now) {
  if (!state.firstSeen[id]) state.firstSeen[id] = now;
  return state.firstSeen[id];
}

export async function bumpHardBlocks(state, id) {
  const next = Number(state.hardBlocks[id] || 0) + 1;
  state.hardBlocks[id] = next;
  return next;
}

export function pickLastGreen(task) {
  if (!task?.lastProgressIso) return null;
  return { iso: task.lastProgressIso, label: 'milestone' };
}

// ─── Stop evaluation (TASK-025) ───────────────────────────────────────────
/**
 * Evaluate the watchdog policy for ONE Stop event and return a normalized result
 * the stop coordinator (stop-coordinator.mjs) can merge with the completion gate's
 * decision:
 *   { kind: 'block', reason }
 *   { kind: 'advisory', systemMessage }
 *   { kind: 'none' }
 *
 * Semantics are the extracted Stop branch of task-watchdog.sh, unchanged:
 * anchors firstSeen once per task in one lock-scoped read-modify-write, then
 * evaluates budgets; split policy + hard trip bumps the task's hardBlocks counter
 * exactly once (cap-checked inside the same critical section); pause policy and
 * degraded/cap-exhausted paths are advisory only and never emit a decision.
 *
 * Throws on infrastructure failure — the coordinator owns the failure policy
 * (advisory lane: reported verbatim, never blocking the completion decision).
 *
 * @param {object} [options]
 * @param {string} options.projectRoot - installed project root
 * @param {number} [options.now] - evaluation clock (epochMs)
 * @param {object} [options.config] - pre-loaded config (defaults to loadConfig of
 *   `<root>/.ukit/storage/config.json`, fail-open defaults)
 * @param {Array} [options.tasks] - pre-discovered in_progress tasks (defaults to
 *   listInProgressTasks(projectRoot))
 * @param {number} [options.lockBudgetMs] - per-acquisition lock budget; the
 *   coordinator passes a short slice so two acquisitions fit the hook deadline
 * @param {string} [options.cycle] - the run's current cycle (`Cycle:` from RUN.md,
 *   `cycle-NN`/`NN`). Task ids restart per cycle, so anchors recorded under a
 *   DIFFERENT cycle say nothing about this cycle's tasks: the state's
 *   firstSeen/hardBlocks are reset and re-stamped before evaluation. Absent or
 *   unparseable → legacy cycle-blind behavior (state kept as-is).
 */
export async function evaluateStopWatchdog({ projectRoot, now = Date.now(), config = null, tasks = null, lockBudgetMs, cycle } = {}) {
  if (!config) config = await loadConfig(path.join(projectRoot, '.ukit', 'storage', 'config.json'));
  if (!tasks) tasks = await listInProgressTasks(projectRoot);

  const statePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'task-watchdog', 'state.json');
  const state = await readState(statePath);
  // Same identity rule as the claim stamps (resumable-run.mjs normalizeClaimCycle):
  // `cycle-NN`/`NN` → `cycle-NN`, anything else → no scoping this pass.
  const cycleMatch = String(cycle ?? '').trim().match(/^(?:cycle-)?(\d+)$/i);
  const cycleTag = cycleMatch ? `cycle-${cycleMatch[1].padStart(2, '0')}` : null;
  // A missing stamp (pre-upgrade state) resets too: the only legacy window is
  // the upgrade transition, and a fresh clock under-enforces mildly where a
  // stale one false-trips a brand-new task. Same-cycle stamps keep everything.
  const staleCycle = cycleTag !== null && state.cycle !== cycleTag;
  const lockOptions = Number.isFinite(lockBudgetMs) ? { deadlineMs: lockBudgetMs } : {};

  // Anchor firstSeen via one lock-scoped read-modify-write (TASK-024 semantics).
  try {
    await mutateWatchdogState(statePath, (fresh) => {
      if (staleCycle) {
        // New cycle: the reused ids are NEW tasks — fresh clocks, fresh caps.
        fresh.firstSeen = {};
        fresh.hardBlocks = {};
      }
      if (cycleTag !== null) fresh.cycle = cycleTag;
      for (const task of tasks) {
        try {
          ensureFirstSeen(fresh, task.id, now);
        } catch {}
      }
    }, lockOptions);
  } catch {}

  // A successful reset above re-anchored everything at `now`; evaluate against
  // the reset view even if the lock failed (empty view → `now` anchors, which
  // can only under-report, never falsely trip a fresh cycle's task).
  const effectiveState = staleCycle ? { firstSeen: {}, hardBlocks: {} } : state;
  const evals = evaluateBudgets({ tasks, state: effectiveState, now, config });
  const hardResults = evals.filter((r) => r.phase === 'hard');
  const softResults = evals.filter((r) => r.phase === 'soft');

  if (hardResults.length === 0) {
    if (softResults.length > 0) {
      return {
        kind: 'advisory',
        systemMessage: softResults.map((r) => describeSoft(r, r.id)).join('\n'),
      };
    }
    return { kind: 'none' };
  }

  const hardPolicy = String(config.taskBudgets?.hardPolicy || 'split');
  const firstHard = hardResults[0];

  if (hardPolicy !== 'split') {
    // pause (or anything non-split) → advisory only, never a decision.
    return {
      kind: 'advisory',
      systemMessage: hardResults.map((r) => describePause({ id: r.id, result: r })).join('\n'),
    };
  }

  // split policy + hard trip: the cap check and the bump are ONE lock-scoped
  // read-modify-write — one invocation bumps at most once (TASK-024).
  let bumped = false;
  const bumpOutcome = await mutateWatchdogState(statePath, (fresh) => {
    const current = Number(fresh.hardBlocks[firstHard.id] || 0);
    if (current >= (HARD_BLOCK_CAP || 2)) return;
    try {
      bumpHardBlocks(fresh, firstHard.id);
      bumped = true;
    } catch {}
  }, lockOptions);
  const persistedBlocks = Number(
    (bumpOutcome.ok ? bumpOutcome.state : state)?.hardBlocks?.[firstHard.id] || 0,
  );

  if (!bumpOutcome.ok || !bumped) {
    return {
      kind: 'advisory',
      systemMessage: describeDegraded({ id: firstHard.id, hardBlocks: persistedBlocks }),
    };
  }

  const task = tasks.find((t) => t.id === firstHard.id) || { id: firstHard.id };
  return {
    kind: 'block',
    reason: describeSplitReason({
      id: firstHard.id,
      result: firstHard,
      hardBlocks: persistedBlocks,
      lastGreen: pickLastGreen(task),
    }),
  };
}
