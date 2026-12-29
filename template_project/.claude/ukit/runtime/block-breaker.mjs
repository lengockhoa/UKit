// block-breaker.mjs — circuit breaker for repeated hook BLOCKS.
//
// Why (2026-10-05): one subagent was respawned ~140 times after the SAME PreToolUse refusal (~22M tokens). The chain
// runner calls `adviseOnBlock()` before it emits a block; the Nth identical block (same tool + normalized reason, within
// a window) also tells the model to STOP, not retry, and report the reason verbatim.
//
// Contract: advisory only (never changes allow/deny), fail-open (error → '' or a short note), off-switch
// `.ukit/storage/config.json` → blockBreaker.enabled=false or UKIT_BLOCK_BREAKER=0. State (bounded):
// `.ukit/storage/cache/block-breaker.json`.
//
// Stop reconciliation: an exhausted denial is stamped `exhaustedAt` and scoped to the session's current route task
// (owner-verified taskInstanceId from the sidecar, else `session:<sid>`, never a shared key).
// `readActiveExhaustedBreaker()` lets the stop-coordinator end such a run as BLOCKED_AND_STOP: never COMPLETE, never a
// block that re-asks the denied action. A changed task or expired window reads as no active denial.
//
// Release is structural; there is NO reset/delete API and no guard or ledger is disabled here. An entry stops matching
// only when (a) the route moves to another task, (b) its window expires, (c) a proven success (exit 0 / is_error:false)
// for the same tool + target is recorded, or (d) the stop-coordinator releases a Stop block whose PRIMARY reason carries
// this obligation's FULL normalized cause (strict denialCauseMatchesStopReason, no token/path overlap), owned by a
// releasable owner (never fail-closed/infrastructure), with no other independent obligation in the merge.
// A denial that needs the owner (permission, credential, external service) is never auto-released: the stop reports
// BLOCKED/ESCALATED verbatim.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const BLOCK_BREAKER_DEFAULTS = Object.freeze({ enabled: true, threshold: 3, windowMinutes: 30 });
const MAX_SESSIONS = 20;
const MAX_SIGS_PER_SESSION = 50;

function readConfig(projectRoot) {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8').replace(/^\uFEFF/, ''));
    const b = cfg && typeof cfg.blockBreaker === 'object' && cfg.blockBreaker ? cfg.blockBreaker : {};
    const threshold = Number.isInteger(b.threshold) && b.threshold >= 2 ? b.threshold : BLOCK_BREAKER_DEFAULTS.threshold;
    const windowMinutes = Number.isFinite(b.windowMinutes) && b.windowMinutes > 0 ? b.windowMinutes : BLOCK_BREAKER_DEFAULTS.windowMinutes;
    return { enabled: b.enabled !== false, threshold, windowMinutes };
  } catch {
    return { ...BLOCK_BREAKER_DEFAULTS };
  }
}

// A dispatch refused only because a running one holds the place, the file or the memory: it ends by itself, so it is a wait,
// never an exhausted obligation and never an owner decision.
const CAPACITY_WAIT = /subagents already running for this task; wait|is being written by running dispatch|heavy job\(s\) already running|only one runs at a time until memory recovers/;

// Same rule/refusal with a different path/id/number must hash identically.
export function normalizeBlockReason(reason) {
  return String(reason || '')
    .replace(/\s+/g, ' ')
    .replace(/(?<![A-Za-z0-9])'[^']*'|"[^"]*"/g, '<Q>')
    .replace(/(?:[A-Za-z]:)?[\\/][\w.\-@\\/]+/g, '<P>')
    .replace(/agent-[0-9a-f]+/gi, 'agent-<A>')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<ID>')
    .replace(/\d+/g, 'N')
    .trim()
    .slice(0, 200);
}

function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return s && typeof s === 'object' && s.sessions && typeof s.sessions === 'object' ? { ...s, sessions: Object.assign(Object.create(null), s.sessions) } : { sessions: Object.create(null) };
  } catch {
    return { sessions: Object.create(null) };
  }
}

// Parallel tool calls refuse in separate hook processes: serialise the read-modify-write or their counts overwrite each
// other. Bounded and fail-open: without the lock the update still happens. A lock older than 2s was abandoned.
// One unchanging lock (its hook was killed) is waited on for 150 ms only; ~0.5s in all while holders take turns.
function withStateLock(file, update) {
  const lock = `${file}.lock`;
  let held = false;
  let seen = null;
  let since = 0;
  let denied = 0;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { /* the write below reports it */ }
  for (let i = 0; i < 100 && !held; i += 1) {
    try { fs.closeSync(fs.openSync(lock, 'wx')); held = true; } catch (error) {
      // read-only or broken folder: waiting cannot help. Windows says EPERM for a moment while a lock is being deleted.
      if (error.code !== 'EEXIST' && !(process.platform === 'win32' && error.code === 'EPERM' && (denied += 1) < 10)) break;
      try {
        const stat = fs.statSync(lock);
        const id = `${stat.ino}:${stat.mtimeMs}`;
        if (id !== seen) { seen = id; since = Date.now(); } else if (Date.now() - since >= 150) break;
        if (Date.now() - stat.mtimeMs > 2000) fs.unlinkSync(lock);
      } catch { /* released meanwhile */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try { return update(); } finally { if (held) { try { fs.unlinkSync(lock); } catch { /* reclaimed as stale */ } } }
}

// Session ids are stored raw; readState() returns a null-prototype session map, so reserved names are plain own keys.
const mapKeySafe = (id) => id;

// Same sidecar filename normalization as execution-ledger.mjs safeSegment().
function safeSegment(value) {
  return String(value || 'default')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96) || 'default';
}

/**
 * Current per-session route task identity — the same storage contract and owner
 * verification as execution-ledger.mjs `readSessionRouteState()` (sync, bounded): the
 * per-session sidecar under `.ukit/storage/cache/route-state/`, adopted only when its
 * embedded `session_id` equals the caller's session. Deliberately NO shared single-slot
 * fallback: a foreign-owned or missing record returns null (the caller scopes to the
 * session itself), so another session's task identity can never leak into this one.
 * @returns {string|null} taskInstanceId, or null when this session has no owned route record.
 */
export function readSessionRouteTaskKey(projectRoot, sessionId) {
  try {
    const id = String(sessionId || '').trim();
    if (!id || !projectRoot) return null;
    const file = path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safeSegment(id)}.json`);
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!state || typeof state !== 'object') return null;
    const owner = state.session_id ?? state.sessionId;
    if (String(owner ?? '').trim() !== id) return null;
    if (state.routePublicationIncomplete === true) return null; // pending publication is not a task identity
    const key = state.taskInstanceId;
    return typeof key === 'string' && key.trim() ? key.trim().slice(0, 120) : null;
  } catch {
    return null;
  }
}

/**
 * Record one block and return the advisory text to append (or '' when under threshold / off).
 * @param {{projectRoot:string, payload?:object, reason:string, now?:number}} args
 */
export function adviseOnBlock({ projectRoot, payload = {}, reason, now = Date.now() }) {
  try {
    if (process.env.UKIT_BLOCK_BREAKER === '0' || !projectRoot || !String(reason || '').trim()) return '';
    // No session id = cannot scope a retry loop to one session (real Claude payloads always carry it).
    if (!payload || !payload.session_id) return '';
    // Only inside an installed UKit workspace: never create `.ukit/` in an arbitrary directory.
    if (!fs.existsSync(path.join(projectRoot, '.ukit/storage'))) return '';
    const cfg = readConfig(projectRoot);
    if (!cfg.enabled) return '';
    const sid = mapKeySafe(String(payload.session_id).slice(0, 80));
    const tool = String(payload.tool_name || payload.hook_event_name || 'unknown');
    const normalized = normalizeBlockReason(reason);
    if (!normalized) return '';
    const sig = crypto.createHash('sha1').update(`${tool}|${normalized}`).digest('hex').slice(0, 16);
    const windowMs = cfg.windowMinutes * 60_000;
    const file = path.join(projectRoot, '.ukit/storage/cache/block-breaker.json');
    const { entry, waits } = withStateLock(file, () => {
      const state = readState(file);

      for (const [id, sigs] of Object.entries(state.sessions)) {
        for (const [k, v] of Object.entries(sigs || {})) if (!v || now - (v.last || 0) > windowMs) delete sigs[k];
        if (!sigs || Object.keys(sigs).length === 0) delete state.sessions[id];
      }
      const sessions = state.sessions[sid] || (state.sessions[sid] = {});
      // Task-scoped ownership: the newest denial belongs to the CURRENT route task. A
      // session-scoped fallback (never a global key) keeps never-routed sessions bounded
      // to themselves; a later route change simply stops matching (stale rejection).
      const taskKey = readSessionRouteTaskKey(projectRoot, sid) || `session:${sid}`;
      let entry = sessions[sig] || (sessions[sig] = { count: 0, first: now, last: now, agents: [], tool, reason: normalized });
      // The count belongs to ONE route task: a denial stamped for a different task is history, not
      // a retry loop of this one. Without this reset, the first block of task B inherited task A's
      // count, fired the STOP directive early and re-stamped the old exhaustion onto B.
      if (entry.taskKey && entry.taskKey !== taskKey) {
        entry = sessions[sig] = { count: 0, first: now, last: now, agents: [], tool, reason: normalized };
      }
      entry.count += 1;
      entry.last = now;
      entry.taskKey = taskKey;
      // Structured target of the denied action (path-like), so only the SAME condition's success can clear it.
      const denied = authoritativeTarget({ tool_input: payload.tool_input });
      if (denied) entry.target = denied;
      // Pinned at the FIRST threshold crossing: from here the obligation is exhausted —
      // the stop-coordinator may reconcile against it truthfully. (>= guards against a
      // lowered threshold skipping the exact-equality crossing.)
      const waits = CAPACITY_WAIT.test(String(reason));
      if (entry.count >= cfg.threshold && !entry.exhaustedAt && !waits) entry.exhaustedAt = now;
      const agent = payload.agent_id || payload.agent_type;
      if (agent && !entry.agents.includes(String(agent)) && entry.agents.length < 50) entry.agents.push(String(agent));

      const sessionIds = Object.keys(state.sessions);
      if (sessionIds.length > MAX_SESSIONS) {
        sessionIds.sort((a, b) => Math.max(0, ...Object.values(state.sessions[b]).map((v) => v.last)) - Math.max(0, ...Object.values(state.sessions[a]).map((v) => v.last)));
        for (const id of sessionIds.slice(MAX_SESSIONS)) delete state.sessions[id];
      }
      const keys = Object.keys(sessions);
      if (keys.length > MAX_SIGS_PER_SESSION) {
        for (const k of keys.sort((a, b) => sessions[a].last - sessions[b].last).slice(0, keys.length - MAX_SIGS_PER_SESSION)) delete sessions[k];
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(state)}\n`);
      fs.renameSync(tmp, file);
      return { entry, waits };
    });

    if (entry.count < cfg.threshold) return '';
    if (waits) return `\nUKIT: this ${tool} start has waited ${entry.count} times. Do not start it again until a running subagent or job has finished; do other ready work or wait for that completion, then start it and continue. This is a normal wait: no owner decision is needed, do not end the task for it.\n`;
    const minutes = Math.max(1, Math.round((now - entry.first) / 60_000));
    const agents = entry.agents.length > 1 ? ` across ${entry.agents.length} distinct agents` : '';
    return [
      '',
      `UKIT CIRCUIT BREAKER: this same ${tool} block has fired ${entry.count} times in ~${minutes} min${agents}.`,
      'Retrying it, or respawning/re-delegating to another agent, will hit the identical refusal and only burn tokens.',
      'STOP now: do not retry this action and do not spawn another agent for it. Report the block reason above to the user VERBATIM and wait for their decision.',
      '(Off-switch: .ukit/storage/config.json -> blockBreaker.enabled=false, or env UKIT_BLOCK_BREAKER=0.)',
      '',
    ].join('\n');
  } catch (error) {
    // Fail open, but visibly: a silently dead breaker is how a loop goes unnoticed.
    return `\n[ukit block-breaker unavailable: ${String(error?.message || error).slice(0, 120)} — block verdict unchanged]\n`;
  }
}

/**
 * Conservative cause match — REPORT-ONLY (matchesStopReason field): does this Stop reason
 * demand the SAME denied obligation the breaker recorded? True only on an affirmative match —
 * the full normalized cause as a substring of the normalized Stop reason, or at least two
 * distinctive tokens (≥8 chars) of the raw cause appearing in it. Release decisions must NOT
 * use this (its token/path heuristics can over-match); they use the strict
 * `denialCauseMatchesStopReason`. Anything ambiguous is false.
 * @returns {boolean}
 */
export function denialMatchesStopReason(entry, stopReason) {
  try {
    const cause = String(entry?.reason || '').trim();
    const stop = String(stopReason || '');
    if (!cause || !stop.trim()) return false;
    const stopNorm = normalizeBlockReason(stop);
    const causeNorm = normalizeBlockReason(cause);
    if (causeNorm && stopNorm && stopNorm.includes(causeNorm)) return true;
    // Structured obligation identity: only STRUCTURED tokens (path/id-like, containing a separator,
    // dot or digit) count as evidence — generic words such as "editable", "resolve" or "inaccessible"
    // never identify an obligation. A PATH-LIKE token (contains '/') is a near-unique target identity:
    // one path hit alone releases. Otherwise TWO structured tokens must both appear verbatim.
    const structured = [...new Set(cause.split(/[^A-Za-z0-9_./-]+/).filter((t) => t.length >= 8 && /[./\-_\d]/.test(t)))];
    if (structured.length === 0) return false;
    const hits = structured.filter((t) => stop.includes(t));
    return hits.some((t) => t.includes('/')) || hits.length >= 2;
  } catch {
    return false;
  }
}

/**
 * STRICT release match (the ONLY matcher a release decision may use): the denied obligation's
 * FULL normalized cause must appear in the normalized Stop reason verbatim. No token-level,
 * path-level or partial overlap counts — a shared path, id or word with a different demand is a
 * different obligation and must keep the block. Anything ambiguous is false (the block stays).
 * @returns {boolean}
 */
export function denialCauseMatchesStopReason(entry, stopReason) {
  try {
    const causeNorm = normalizeBlockReason(entry?.reason);
    const stopNorm = normalizeBlockReason(stopReason);
    return Boolean(causeNorm) && Boolean(stopNorm) && stopNorm.includes(causeNorm);
  } catch {
    return false;
  }
}

/**
 * Allowed-success invalidation: an allowed (non-blocked) PostToolUse for a tool proves the
 * denied condition for that tool moved on, so this session's exhausted entries for THAT tool
 * are dropped for the current task only. Scoped: other tools, other sessions and other tasks
 * are untouched (no blanket release, no reset API); the entry is removed, not disabled.
 * Fail-open: any error is ignored.
 * @param {{projectRoot:string, payload?:object, now?:number}} args
 * @returns {number} number of exhausted entries invalidated
 */
// Authoritative success = the PostToolUse tool_response carries an EXPLICIT affirmative native
// result — Bash exit_code/exitCode === 0, or an explicit is_error/isError === false on a file-shaped
// response that names the SAME file — and is for the SAME target the denial recorded
// (authoritativeTarget). A MISSING response proves nothing, a failed exit is not success, and an
// empty or stdout-only object is not affirmative proof.
function authoritativeTarget(payload) {
  const input = payload?.tool_input || {};
  if (typeof input.file_path === 'string' && input.file_path) return `path:${input.file_path}`;
  return null; // Bash and others carry no comparable target: never clears (conservative).
}
// Missing signal is NOT success: an affirmative native result is required. Either an explicit
// exit 0 (Bash exit_code/exitCode), or an explicit is_error:false on a file-shaped response that
// names the SAME file the denial recorded. Empty objects and stdout-only responses never clear.
function isAuthoritativeSuccess(payload) {
  const resp = payload?.tool_response;
  if (resp === undefined || resp === null || resp === '') return false;
  if (typeof resp !== 'object' || Array.isArray(resp)) return false;
  if (resp.is_error === true || resp.isError === true) return false;
  if (resp.exit_code !== undefined && resp.exit_code !== 0) return false;
  if (resp.exitCode !== undefined && resp.exitCode !== 0) return false;
  if (resp.exit_code === 0 || resp.exitCode === 0) return true;
  const fileInput = payload?.tool_input?.file_path;
  const fileShaped = typeof resp.filePath === 'string' && typeof fileInput === 'string' && resp.filePath === fileInput;
  return fileShaped && (resp.is_error === false || resp.isError === false);
}
export function recordAllowedSuccess({ projectRoot, payload = {} } = {}) {
  try {
    if (process.env.UKIT_BLOCK_BREAKER === '0' || !projectRoot) return 0;
    const sid = payload && payload.session_id ? mapKeySafe(String(payload.session_id).slice(0, 80)) : '';
    const tool = String(payload?.tool_name || '');
    if (!sid || !tool) return 0;
    if (!isAuthoritativeSuccess(payload)) return 0;
    const target = authoritativeTarget(payload);
    if (!target) return 0;
    const file = path.join(projectRoot, '.ukit/storage/cache/block-breaker.json');
    if (!readState(file).sessions[sid]) return 0; // every allowed call lands here: lock only when there may be work
    // the same lock as a refusal, or its write from an older read brings the cleared entry back
    return withStateLock(file, () => {
      const state = readState(file);
      const sigs = state.sessions[sid];
      if (!sigs) return 0;
      const currentTaskKey = readSessionRouteTaskKey(projectRoot, sid) || `session:${sid}`;
      let removed = 0;
      for (const [k, entry] of Object.entries(sigs)) {
        if (entry && entry.exhaustedAt && entry.tool === tool && entry.taskKey === currentTaskKey
          && entry.target === target) {
          delete sigs[k];
          removed += 1;
        }
      }
      if (removed === 0) return 0;
      if (Object.keys(sigs).length === 0) delete state.sessions[sid];
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(state)}\n`);
      fs.renameSync(tmp, file);
      return removed;
    });
  } catch {
    return 0;
  }
}

/**
 * The active exhausted denial for THIS session's CURRENT route task, if any — the
 * read-side of the breaker for stop reconciliation. Matching is task/session-scoped:
 * an entry matches only while (a) its taskKey equals the session's CURRENT route task
 * identity (session-scoped fallback; no global fallback), (b) its last denial is inside
 * the configured window (expiry = conditions moved on), and (c) it actually crossed the
 * threshold (`exhaustedAt`). Under-threshold entries and other sessions' entries never
 * match. Fail-open: any read error returns null — an unreadable breaker never changes a
 * stop verdict, and nothing here deletes or disables state.
 * @param {{projectRoot:string, payload?:object, now?:number, stopReason?:string}} args
 * @returns {object|null} { tool, reason, count, first, last, exhaustedAt, taskKey, matchesStopReason }
 */
export function readActiveExhaustedBreaker({ projectRoot, payload = {}, now = Date.now(), stopReason = '' } = {}) {
  try {
    if (process.env.UKIT_BLOCK_BREAKER === '0' || !projectRoot) return null;
    const sid = payload && payload.session_id ? mapKeySafe(String(payload.session_id).slice(0, 80)) : '';
    if (!sid) return null;
    if (!fs.existsSync(path.join(projectRoot, '.ukit/storage'))) return null;
    const cfg = readConfig(projectRoot);
    if (!cfg.enabled) return null;
    const windowMs = cfg.windowMinutes * 60_000;
    const file = path.join(projectRoot, '.ukit/storage/cache/block-breaker.json');
    const sigs = readState(file).sessions[sid];
    if (!sigs) return null;
    const currentTaskKey = readSessionRouteTaskKey(projectRoot, sid) || `session:${sid}`;
    let best = null;
    for (const entry of Object.values(sigs)) {
      if (!entry || !entry.exhaustedAt) continue;
      if (now - (entry.last || 0) > windowMs) continue;
      if (String(entry.taskKey || '') !== currentTaskKey) continue;
      if (!best || (entry.last || 0) > (best.last || 0)) best = entry;
    }
    if (!best) return null;
    return {
      tool: best.tool,
      reason: String(best.reason || ''),
      count: best.count,
      first: best.first,
      last: best.last,
      exhaustedAt: best.exhaustedAt,
      taskKey: best.taskKey,
      matchesStopReason: stopReason ? denialMatchesStopReason(best, stopReason) : null,
    };
  } catch {
    return null;
  }
}
