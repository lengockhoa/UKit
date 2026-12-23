// omp-task-dispatch-guard.mjs — block-only preflight for OMP `task` dispatches.
// OMP's embedded validator (18.12.5) rejects an ordinary agent that carries `sourceSession` or `model` even when empty, and
// both at the batch root; the model then re-sends the same payload, so one bad field can loop a dispatch.
// - preflightOmpTaskDispatch() runs before the native validator. A valid dispatch is returned as-is and NEVER touches disk;
//   an invalid one is blocked with `violations`, the `removeFields` paths and `guidance` (the host cannot rewrite input).
// - validateOmpTaskArgs() checks only that confirmed restriction: presence alone is the violation. Seance items are left to
//   the native validator, and an agent is never switched to seance.
// - Repeat blocks are counted per (session, taskInstanceId, dispatch shape), full ids hashed. Without a session or task
//   instance id the dispatch is blocked WITHOUT recording a count. At OMP_DISPATCH_MAX_RETRIES the guidance says STOP. The
//   count sits behind the shared async lock and survives a compact or reload; only hashed keys and counters are stored.
// - The fingerprint EXCLUDES task prose, name, read and status (a reworded prompt is the same stuck dispatch) and keeps
//   agent, the offending fields with their values, tools and isolation, so a different branch has its own count.
// Fail-CLOSED for input known to be invalid: a lock timeout or I/O error still BLOCKS ('lock-unavailable'/'internal-error').

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withAsyncLock } from './async-lock.mjs';

export const OMP_DISPATCH_MAX_RETRIES = 2;
const STATE_FILE_NAME = 'omp-task-dispatch-guard.json';
const MAX_ENTRIES = 200;
const LOCK_BUDGET_MS = 1_000;
const ENTRY_TTL_MS = 24 * 60 * 60_000;
const SEANCE_AGENT = 'seance';
// Fields the OMP validator rejects when present on an ordinary agent or the batch
// root. Presence alone (even '' / [] / null) is the violation.
const ORDINARY_FORBIDDEN_FIELDS = ['sourceSession', 'model'];

/**
 * Check the confirmed OMP 18.12.5 ordinary restriction on task dispatch arguments.
 * Pure: never mutates `args`, never talks to disk, and does NOT validate seance tasks
 * (the native validator owns all seance rules).
 * @param {object} args - single task object, or a batch `{ tasks: [...] }`
 * @returns {{ valid: boolean, violations: Array<{code: string, path: string, field: string}> }}
 */
export function validateOmpTaskArgs(args) {
  const violations = [];
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return { valid: true, violations };
  }
  const isBatch = Array.isArray(args.tasks);
  // Batch-root fields are only a violation in batch shape; a single task object's own
  // fields are validated as that task below.
  if (isBatch) {
    for (const field of ORDINARY_FORBIDDEN_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(args, field)) {
        violations.push({ code: 'batch-root-field-present', path: field, field });
      }
    }
  }
  const tasks = isBatch ? args.tasks : [args];
  tasks.forEach((task, index) => {
    if (!task || typeof task !== 'object' || Array.isArray(task)) return;
    // The host trims the agent name before dispatch, so the seance comparison must
    // trim too — a padded '  seance  ' agent is a seance task, not an ordinary one.
    if (taskAgent(task) === SEANCE_AGENT) return; // native validator owns seance rules
    const label = isBatch ? `tasks[${index}]` : 'task';
    for (const field of ORDINARY_FORBIDDEN_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(task, field)) {
        violations.push({ code: 'ordinary-field-present', path: `${label}.${field}`, field });
      }
    }
  });
  return { valid: violations.length === 0, violations };
}

/**
 * Stable shape fingerprint for repeat counting: includes agent, the presence AND value
 * of the offending fields, tools and isolation; deliberately excludes task prose,
 * name, read and status so a reworded prompt cannot reset the count.
 * @param {object} args
 * @returns {string}
 */
export function ompTaskDispatchFingerprint(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'empty';
  const shape = {};
  for (const field of ORDINARY_FORBIDDEN_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(args, field)) shape[field] = normalizeValue(args[field]);
  }
  const tasks = Array.isArray(args.tasks) ? args.tasks : [args];
  shape.tasks = tasks.map((task) => {
    if (!task || typeof task !== 'object' || Array.isArray(task)) return { agent: String(task) };
    const item = { agent: taskAgent(task) };
    for (const field of ORDINARY_FORBIDDEN_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(task, field)) item[field] = normalizeValue(task[field]);
    }
    if (Array.isArray(task.tools)) item.tools = task.tools.map((t) => normalizeValue(t));
    if (task.isolation !== undefined) item.isolation = normalizeValue(task.isolation);
    if (task.isolated !== undefined) item.isolated = normalizeValue(task.isolated);
    return item;
  });
  return JSON.stringify(shape);
}

// The host trims the agent name before dispatch; mirror that here so a padded agent
// is classified and fingerprinted as its trimmed value.
function taskAgent(task) {
  return String(task?.agent ?? '').trim();
}

// Key-order-stable, content-exact serialization: arrays serialize their items (so
// same-length different-value arrays never collide), objects sort their keys (so
// insertion order never changes the fingerprint), and only whitespace-only strings
// collapse to 'empty'. The fingerprint must isolate the ACTUAL offending field value.
function normalizeValue(value) {
  if (value === null) return ['null'];
  if (Array.isArray(value)) return ['array', value.map(normalizeValue)];
  if (typeof value === 'object') {
    return ['object', Object.keys(value).sort().map((key) => [key, normalizeValue(value[key])])];
  }
  if (typeof value === 'string') return ['string', value.trim() === '' ? '' : value];
  return [typeof value, String(value)];
}

// Full, untruncated session id — slicing (e.g. to 80 chars) would let two distinct
// long session ids that share a prefix collide into one budget.
function countKey(sessionId, taskInstanceId, fingerprint) {
  return crypto.createHash('sha1').update(`${sessionId}\u0000${taskInstanceId}\u0000${fingerprint}`).digest('hex').slice(0, 16);
}

function stateFilePath(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', STATE_FILE_NAME);
}

function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return s && typeof s === 'object' && s.entries && typeof s.entries === 'object' ? s : { entries: {} };
  } catch {
    return { entries: {} };
  }
}

function guidanceFor(violations, exhausted, attempts) {
  const lines = violations.map((v) => {
    if (v.code === 'batch-root-field-present') {
      return `Remove field \`${v.field}\` from the batch root: the OMP task validator rejects it there. Keep the tasks[] items unchanged.`;
    }
    return `Remove field \`${v.field}\` from ${v.path}: an ordinary agent (agent !== 'seance') must not carry it — any value, even '' or null, is rejected. Keep the agent, tools and isolation unchanged; do not switch the agent.`;
  });
  // Live omp 18.20.0 run (2026-12-10): a small model sent `sourceSession: ""` / `model: ""`, was blocked three
  // times, and then told the owner "the task schema requires these fields" and dropped the subagent. Both fields are
  // optional (`sourceSession?`, `model?`) in omp's own task schema, so say so: the fix is to omit the key entirely.
  if (violations.some((v) => v.code !== 'batch-root-field-present')) {
    lines.push('Both fields are optional in the omp task schema: delete the keys entirely (do not send them empty) and resend the same dispatch.');
  }
  if (exhausted) {
    lines.push(`This exact invalid dispatch was already blocked ${attempts} times for this task. STOP retrying it: apply the removal above ONCE, or record this reviewer as NOT_RUN with the actual reason. Continue independent authorized work; do not invent configuration changes or bypass a denied tool.`);
  }
  return lines.join(' ');
}

/**
 * Block-only preflight for one OMP task dispatch. See the module header for the full
 * contract. Never rewrites `args`; never validates seance tasks; valid calls never
 * touch disk.
 * @param {{
 *   projectRoot: string,
 *   sessionId?: string,
 *   taskInstanceId?: string,
 *   args: object,
 *   now?: number,
 * }} input
 * @returns {Promise<{
 *   action: 'allow' | 'block',
 *   args: object,
 *   violations?: Array<object>,
 *   removeFields?: string[],
 *   guidance?: string,
 *   attempts?: number,
 *   exhausted?: boolean,
 *   reason?: 'unscoped' | 'lock-unavailable' | 'internal-error',
 * }>}
 */
export async function preflightOmpTaskDispatch({ projectRoot, sessionId, taskInstanceId, args, now = Date.now() }) {
  const verdict = validateOmpTaskArgs(args);
  if (verdict.valid) {
    return { action: 'allow', args };
  }
  const removeFields = verdict.violations.map((v) => v.path);
  const blockBase = { action: 'block', args, violations: verdict.violations, removeFields };
  try {
    // A count requires a scoppable identity. Without it the dispatch is blocked
    // WITHOUT recording or borrowing any count entry.
    const scoped = projectRoot && sessionId && taskInstanceId
      && fs.existsSync(path.join(projectRoot, '.ukit', 'storage'));
    if (!scoped) {
      return { ...blockBase, guidance: guidanceFor(verdict.violations, false, 0), reason: 'unscoped' };
    }
    const key = countKey(sessionId, taskInstanceId, ompTaskDispatchFingerprint(args));
    const file = stateFilePath(projectRoot);
    const outcome = await withAsyncLock(file, { deadlineMs: LOCK_BUDGET_MS }, async () => {
      const state = readState(file);
      for (const [k, v] of Object.entries(state.entries)) {
        if (!v || now - (v.last || 0) > ENTRY_TTL_MS) delete state.entries[k];
      }
      const keys = Object.keys(state.entries);
      if (!state.entries[key] && keys.length >= MAX_ENTRIES) {
        for (const k of keys.sort((a, b) => (state.entries[a].last || 0) - (state.entries[b].last || 0)).slice(0, keys.length - MAX_ENTRIES + 1)) {
          delete state.entries[k];
        }
      }
      const entry = state.entries[key] || (state.entries[key] = { count: 0, first: now });
      entry.count += 1;
      entry.last = now;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(state)}\n`);
      fs.renameSync(tmp, file);
      return entry.count;
    });
    if (!outcome.ok) {
      // Fail closed: the payload is known-invalid, so block it even without a count.
      return { ...blockBase, guidance: guidanceFor(verdict.violations, false, 0), reason: 'lock-unavailable' };
    }
    const attempts = outcome.value;
    // STOP guidance starts once the count REACHES the bound (after two identical
    // blocks, by default) — not on the block after them.
    const exhausted = attempts >= OMP_DISPATCH_MAX_RETRIES;
    return { ...blockBase, guidance: guidanceFor(verdict.violations, exhausted, attempts), attempts, exhausted };
  } catch (error) {
    return {
      ...blockBase,
      guidance: guidanceFor(verdict.violations, false, 0),
      reason: 'internal-error',
      note: `omp dispatch guard count unavailable: ${String(error?.message || error).slice(0, 120)}`,
    };
  }
}
