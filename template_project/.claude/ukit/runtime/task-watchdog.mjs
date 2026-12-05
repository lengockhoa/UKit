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
 *   (UKit v4: the Stop-branch evaluator was retired — budgets surface only as
 *   PostToolUse advisories; nothing here blocks or continues a turn.)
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
