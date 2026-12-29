// Deterministic local loop detection for Stop blocks (no LLM/network). Release is not approval.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { withAsyncLock } from './async-lock.mjs';

const DEFAULTS = { enabled: true, maxNoProgressBlocks: 3 };
const MAX_SESSIONS = 20;
const MAX_CAUSES = 20;
const cache = (root, name) => path.join(root, '.ukit', 'storage', 'cache', name);
const sha = (t) => crypto.createHash('sha1').update(String(t)).digest('hex').slice(0, 16);
const readJson = async (f, d) => { try { const v = JSON.parse((await fs.readFile(f, 'utf8')).replace(/^\uFEFF/, '')); return v && typeof v === 'object' ? v : d; } catch { return d; } };
async function writeJson(f, v) {
  await fs.mkdir(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(v)}\n`, 'utf8');
  await fs.rename(tmp, f);
}

export function reasonCodeFor(owner, reason) {
  const norm = String(reason || '').split('\n', 1)[0]
    .replace(/(?<![A-Za-z0-9])'[^']*'|"[^"]*"/g, '<Q>').replace(/(?:[A-Za-z]:)?[\\/][\w.\-@\\/]+/g, '<P>')
    .replace(/\d+/g, 'N').replace(/\s+/g, ' ').trim().slice(0, 160);
  return `${owner || 'unknown'}:${sha(norm)}`;
}

export async function loadLoopConfig(root) {
  const c = (await readJson(path.join(root, '.ukit', 'storage', 'config.json'), {})).loopBreaker || {};
  const num = (v, d) => (Number.isFinite(v) ? Math.max(1, v) : d);
  return {
    enabled: typeof c.enabled === 'boolean' ? c.enabled : DEFAULTS.enabled,
    maxNoProgressBlocks: Math.floor(num(c.maxNoProgressBlocks, DEFAULTS.maxNoProgressBlocks)),
  };
}

// Task-relevant evidence only: RUN.md cursor, banked ledger evidence, trusted prompt.
// The shared route slot is single-owner and published in two steps. Pending, mismatched-revision
// or foreign-session state yields {} (mode UNKNOWN => no early release, no prompt in the
// fingerprint). An ownerless legacy state (no sessionId, no revision) keeps its old meaning.
async function coherentRoutingContext(root, sessionId) {
  const id = String(sessionId || '').trim();
  const state = await readJson(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), {});
  if (state.routePublicationIncomplete) return {};
  const owner = String(state.sessionId || '').trim();
  if (owner && id && owner !== id) return {};
  if (state.routePersistenceRevision && !id) return {};
  if (id) {
    const safe = id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
    const sidecar = await readJson(cache(root, path.join('route-state', `${safe}.json`)), {});
    if (sidecar.routePublicationIncomplete) return {};
    if (state.routePersistenceRevision && sidecar.routePersistenceRevision !== state.routePersistenceRevision) return {};
  }
  return state.routingContext || {};
}

// Git HEAD sha read straight from .git (no spawn). A commit moves HEAD, which stales prior
// verification verdicts, so re-verifying after a commit is progress, not a stalled retry.
async function gitHead(root) {
  try {
    const head = (await fs.readFile(path.join(root, '.git', 'HEAD'), 'utf8')).trim();
    const m = /^ref:\s*(\S+)$/.exec(head);
    if (!m) return head.slice(0, 40);
    try { return (await fs.readFile(path.join(root, '.git', ...m[1].split('/')), 'utf8')).trim().slice(0, 40); } catch {}
    const packed = await fs.readFile(path.join(root, '.git', 'packed-refs'), 'utf8');
    return packed.split('\n').find((l) => l.endsWith(` ${m[1]}`))?.split(' ')[0] || '';
  } catch { return ''; }
}

export async function progressFingerprint(root, runRoot = root, payload = {}) {
  let cur = 'no-run';
  try {
    const t = await fs.readFile(path.join(runRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    // Cycle is part of progress identity: a reused task id under a new cycle is a new cycle's
    // progress, not the previous cycle's stalled fingerprint carried over.
    cur = ['Cycle', 'Phase', 'Cursor', 'Next'].map((n) => t.match(new RegExp(`^${n}:[^\\S\\r\\n]*(.*)$`, 'm'))?.[1] || '').join('|');
  } catch {}
  const id = payload.session_id ? String(payload.session_id).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96)
    : payload.transcript_path ? `transcript-${crypto.createHash('sha256').update(String(payload.transcript_path)).digest('hex').slice(0, 20)}` : 'default';
  const led = await readJson(cache(root, path.join('exec-ledger', `${id || 'default'}.json`)), {});
  const bank = (f) => Object.keys(led[f] && typeof led[f] === 'object' ? led[f] : {}).sort();
  const rc = await coherentRoutingContext(root, payload.session_id);
  return sha(JSON.stringify([cur, bank('bankedWrites'), bank('bankedVerifications'), rc.lastExplicitUserPromptText || '', rc.mutationOrder, rc.planOnly, await gitHead(root)]));
}

// Mode: router-stamped routingContext only.
export async function trustedTaskMode(root, payload = {}) {
  const rc = await coherentRoutingContext(root, payload?.session_id);
  if (rc.planOnly === true) return 'REPORT_ONLY';
  if (rc.mutationOrder === false) return 'READ_ONLY';
  return rc.mutationOrder === true ? 'IMPLEMENTATION' : null;
}

export async function recordBlock({ projectRoot, sessionId, hookEvent = 'Stop', reasonCode, cause = reasonCode, fingerprint, taskExecutionMode = null, stopHookActive = false, now = Date.now(), cfg, lockBudgetMs = 600 }) {
  if (!projectRoot || !sessionId || !reasonCode) return null;
  const config = cfg || await loadLoopConfig(projectRoot);
  const stateFile = cache(projectRoot, 'loop-state.json');
  const run = async () => {
    const state = await readJson(stateFile, {});
    const sessions = Object.assign(Object.create(null), state.sessions && typeof state.sessions === 'object' && !Array.isArray(state.sessions) ? state.sessions : {});
    // Session ids are host-supplied: '__proto__' must be an own key, never the prototype accessor.
    // Host-supplied ids that name Object.prototype members must not index the plain-object map.
    const rawSid = String(sessionId).slice(0, 80);
    const sid = rawSid; // raw key: sessions is a null-prototype map, so reserved names are plain own keys
    const causes = Object.hasOwn(sessions, sid) && sessions[sid] && typeof sessions[sid] === 'object' ? (sessions[sid] = Object.assign(Object.create(null), sessions[sid])) : (sessions[sid] = Object.create(null));
    const key = `${hookEvent}|${cause}`;
    const prev = causes[key];
    const repeated = Boolean(prev);
    const progressChanged = repeated && prev.progressFingerprint !== fingerprint;
    const stale = repeated && !progressChanged;
    // Terminal records persist (LRU-bounded) until task-relevant progress.
    const term = stale && prev.terminal === true;
    const rec = {
      sessionId: sid, hookEvent, reasonCode, progressFingerprint: fingerprint,
      attemptCount: stale ? prev.attemptCount + (term ? 0 : 1) : 1,
      firstBlockedAt: stale ? prev.firstBlockedAt : now, lastBlockedAt: now,
      progressChanged, taskExecutionMode: taskExecutionMode || 'UNKNOWN',
    };
    const quick = stale && (stopHookActive === true || taskExecutionMode === 'READ_ONLY' || taskExecutionMode === 'REPORT_ONLY');
    const limitReached = term || rec.attemptCount > config.maxNoProgressBlocks || quick;
    if (limitReached) rec.terminal = true;
    causes[key] = rec;
    // Retention: never evict the current record; terminal records go last. Beyond 20 terminal
    // sessions/causes the oldest terminal one is dropped and gets one fresh bounded budget.
    const keep = (o, cur, max) => Object.keys(o).sort((a, b) => (b === cur) - (a === cur) || rank(o[b]) - rank(o[a])).slice(max);
    const rank = (v) => (v.terminal || Object.values(v).some((x) => x.terminal) ? 1e15 : 0) + (v.lastBlockedAt || Math.max(0, ...Object.values(v).map((x) => x.lastBlockedAt || 0)));
    for (const id of keep(sessions, sid, MAX_SESSIONS)) delete sessions[id];
    for (const k of keep(causes, key, MAX_CAUSES)) delete causes[k];
    await writeJson(stateFile, { sessions });
    const mf = cache(projectRoot, 'loop-metrics.json');
    const m = await readJson(mf, {});
    const inc = (k) => { m[k] = (m[k] || 0) + 1; };
    inc('stop_block_count');
    if (repeated) inc('repeated_block_count');
    if (stale) inc('retry_without_progress');
    if (limitReached && !term) {
      inc('loop_break_count');
      m.time_to_safe_stop_ms_last = now - rec.firstBlockedAt;
    }
    await writeJson(mf, m);
    return { attemptCount: rec.attemptCount, limitReached, firstBlockedAt: rec.firstBlockedAt };
  };
  try {
    const out = await withAsyncLock(stateFile, { deadlineMs: lockBudgetMs }, run);
    if (out.ok) return out.value;
  } catch {}
  try { return await run(); } catch { return null; }
}

export async function applyLoopBreak({ merged, projectRoot, runRoot, payload, sessionKey, now, lockBudgetMs, progressExtra = '' }) {
  if (merged.decision !== 'block' || merged.policyOwner === 'fail-closed') return merged;
  const cfg = await loadLoopConfig(projectRoot);
  if (!cfg.enabled) return merged;
  const mode = await trustedTaskMode(projectRoot, payload);
  const res = await recordBlock({
    projectRoot, sessionId: sessionKey, reasonCode: reasonCodeFor(merged.policyOwner, merged.reason), cause: merged.policyOwner || 'unknown',
    // progressExtra: caller-owned work state outside the handoff/ledger/git inputs (the mission plan + task graph), so a
    // block re-issued after recorded progress (e.g. a milestone done) is not misreported as "no change in the work state".
    fingerprint: progressExtra ? sha(`${await progressFingerprint(projectRoot, runRoot, payload)}|${progressExtra}`) : await progressFingerprint(projectRoot, runRoot, payload), taskExecutionMode: mode,
    stopHookActive: payload?.stop_hook_active === true, now, cfg, lockBudgetMs,
  });
  if (!res?.limitReached) return merged;
  const minutes = Math.max(0, Math.round((now - res.firstBlockedAt) / 60_000));
  // attemptCount includes the current block, which is released rather than refused.
  const refused = Math.max(1, res.attemptCount - 1);
  const note = [
    `[ukit-loop-breaker] BLOCKED/ESCALATED: ${merged.policyOwner} refused this stop ${refused} consecutive ${refused === 1 ? 'time' : 'times'} with no change in the work state (~${minutes} min, mode ${mode || 'UNKNOWN'}).`,
    `Unresolved blocker: ${String(merged.reason || '').split('\n', 1)[0].slice(0, 200)}`,
    'Stop released. This is NOT approval: completion evidence was not accepted by the blocking policy; this does not mean no verification ran; no safety/permission denial is lifted.',
    'Report it verbatim; do not retry, wake up, or resume any handoff.',
  ].join('\n');
  // The release is a terminal diagnostic, not another carrier for prior hook
  // output. Re-appending that output can recursively amplify escalation text.
  return { ...merged, decision: null, reason: undefined, loopBreak: true, policyOwner: 'loop-breaker', systemMessage: note };
}
