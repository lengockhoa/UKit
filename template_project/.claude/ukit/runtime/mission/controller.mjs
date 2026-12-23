// V5-08: session-level controller lease for the mission scheduler. One session holds a renewable lease with a generation
// number; every takeover (expired lease, other session) bumps the generation, so a stale controller is fenced.
//   acquireController({projectRoot, missionId, sessionKey, ttlMs?, now?, generation?})
//       -> {ok:true, generation, tookOver?, refreshed?} | {ok:false, reason:'controller-held'|'stale-generation'|'busy', holder?}
//   guardController(...same)  -> {ok:true, enforced:false} when no lease was ever taken (opt-in: other flows unchanged),
//       otherwise exactly acquireController (the holder renews, an expired lease is taken over, an active foreign lease refuses).
//   renewController / releaseController / controllerStatus.
// Same semantics as the task-claim lease in resumable-run.mjs (TTL heartbeat + generation fence), kept in its own file under
// the mission dir: the task-claim registry feeds `agents:none-running`, which a controller lease must not count toward.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { withAsyncLock } from '../async-lock.mjs';
import { missionDir, writeJsonAtomicFile, readActive } from './store.mjs';
import { verifyWorktreeBinding } from './worktree-binding.mjs';

export const CONTROLLER_TTL_MS = 15 * 60 * 1000;
const file = (projectRoot, missionId) => path.join(missionDir(projectRoot, missionId), 'controller.json');
const read = (f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && typeof j === 'object' ? j : null; } catch { return null; } };
const active = (l, now) => Number.isFinite(l?.heartbeat) && Number.isFinite(l?.ttlMs) && now - l.heartbeat <= l.ttlMs;
const holderOf = (l) => ({ owner: l.owner, generation: l.generation, heartbeat: l.heartbeat, ttlMs: l.ttlMs, ...(l.claim ? { claim: l.claim } : {}), ...(l.source ? { source: l.source } : {}) });
// V5-08 #189/#398: the scope a session said it controls and the checkout it was granted on stay in the lease (renew, release).
const claimOf = (c) => { const o = {}; for (const k of ['task', 'project', 'worktree']) if (c?.[k]) o[k] = String(c[k]).slice(0, 300); return Object.keys(o).length ? o : null; };
const sourceOf = (root) => { const g = (a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', timeout: 700, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; } }; const head = g(['rev-parse', 'HEAD']); return head ? { head, branch: g(['rev-parse', '--abbrev-ref', 'HEAD']) } : null; };

export function controllerStatus(projectRoot, missionId, { now = Date.now() } = {}) {
  const l = read(file(projectRoot, missionId));
  return l ? { held: true, active: active(l, now), ...holderOf(l) } : { held: false, active: false };
}

async function mutate(projectRoot, missionId, fn) {
  const f = file(projectRoot, missionId);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const r = await withAsyncLock(f, { deadlineMs: 800 }, async () => fn(read(f), (next) => writeJsonAtomicFile(f, next)));
  return r?.ok === true && r.value ? r.value : { ok: false, reason: 'busy' };
}

// V5-08 #122: before a session takes active control, the task, project and worktree it claims must be the ones this mission
// is bound to (the lease itself only fences owner + generation). `claim` is optional; each given field is checked, none = unchanged.
//   task     -> the mission id the caller means to control, and the session must not be bound to another mission
//   project  -> must resolve to the repository root recorded on the mission
//   worktree -> must be a git-listed worktree this session provably claimed (worktree-binding verdict)
// -> {ok:false, reason:'identity-mismatch', field, detail} before any lease is read or written.
// realpathSync.native returns the on-disk letter case (macOS/Windows), so two spellings of one existing path compare equal.
const realOf = (p) => {
  try { return (fs.realpathSync.native || fs.realpathSync)(p); } catch { /* fall through */ }
  try { return fs.realpathSync(p); } catch { return path.resolve(String(p)); }
};
// Windows paths compare case-insensitively with either separator; POSIX stays exact.
export const samePath = (a, b, platform = process.platform) => {
  const n = (p) => (platform === 'win32' ? realOf(p).replace(/\\/g, '/').toLowerCase() : realOf(p));
  return n(a) === n(b);
};
export function checkControlClaim({ projectRoot, missionId, sessionKey, claim } = {}) {
  if (!claim || typeof claim !== 'object') return null;
  const bad = (field, detail) => ({ ok: false, reason: 'identity-mismatch', field, detail });
  const active = readActive(projectRoot);
  if (claim.task !== undefined && claim.task !== null) {
    if (String(claim.task) !== missionId) return bad('task', `claimed ${claim.task}, mission is ${missionId}`);
    const bound = active?.sessions?.[sessionKey]?.missionId;
    if (bound && bound !== missionId) return bad('task', `session is bound to ${bound}`);
  }
  if (claim.project) {
    const rec = active?.repoRoot;
    if (!rec || !samePath(rec, claim.project)) return bad('project', `claimed ${claim.project}, mission repository is ${rec || 'unrecorded'}`);
  }
  if (claim.worktree) {
    const v = verifyWorktreeBinding({ projectRoot, sessionKey, worktree: claim.worktree });
    if (!v.worktree) return bad('worktree', `${claim.worktree} is not a provable worktree of this session (${v.reason})`);
  }
  return null;
}

export async function acquireController({ projectRoot, missionId, sessionKey, ttlMs = CONTROLLER_TTL_MS, now = Date.now(), generation = null, claim = null } = {}) {
  if (!projectRoot || !missionId || !sessionKey) return { ok: false, reason: 'invalid' };
  const mismatch = checkControlClaim({ projectRoot, missionId, sessionKey, claim });
  if (mismatch) return mismatch;
  try {
    return await mutate(projectRoot, missionId, (cur, write) => {
      if (cur && active(cur, now) && cur.owner !== sessionKey) return { ok: false, reason: 'controller-held', holder: holderOf(cur) };
      if (cur && cur.owner === sessionKey && active(cur, now)) {
        if (generation !== null && Number(generation) !== cur.generation) return { ok: false, reason: 'stale-generation', holder: holderOf(cur) };
        write({ ...cur, heartbeat: now, ...(claimOf(claim) ? { claim: claimOf(claim) } : {}) });
        return { ok: true, generation: cur.generation, refreshed: true };
      }
      // No lease, or an expired one (this session's own too): a new grant always bumps the fencing generation.
      if (generation !== null && cur && Number(generation) !== cur.generation) return { ok: false, reason: 'stale-generation', holder: holderOf(cur) };
      const next = { owner: sessionKey, generation: (Number(cur?.generation) || 0) + 1, acquiredAt: now, heartbeat: now, ttlMs: Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : CONTROLLER_TTL_MS };
      const scope = claimOf(claim); const source = sourceOf(projectRoot);
      if (scope) next.claim = scope;
      if (source) next.source = source;
      // A takeover keeps whose control it replaced, on which scope and checkout.
      if (cur) next.previous = { owner: cur.owner, generation: cur.generation, ...(cur.claim ? { claim: cur.claim } : {}), ...(cur.source ? { source: cur.source } : {}) };
      write(next);
      return { ok: true, generation: next.generation, ...(cur ? { tookOver: true } : {}) };
    });
  } catch { return { ok: false, reason: 'busy' }; }
}

export async function guardController(args = {}) {
  const { projectRoot, missionId } = args;
  if (!projectRoot || !missionId || !args.sessionKey) return { ok: true, enforced: false };
  if (!fs.existsSync(file(projectRoot, missionId))) return { ok: true, enforced: false };
  return acquireController(args);
}

export async function renewController(args = {}) {
  const st = controllerStatus(args.projectRoot, args.missionId, { now: args.now });
  if (!st.held || st.owner !== args.sessionKey) return { ok: false, reason: 'not-holder' };
  return acquireController(args);
}

export async function releaseController({ projectRoot, missionId, sessionKey, generation = null } = {}) {
  try {
    return await mutate(projectRoot, missionId, (cur, write) => {
      if (!cur) return { ok: true, released: false };
      if (cur.owner !== sessionKey) return { ok: false, reason: 'not-holder' };
      if (generation !== null && Number(generation) !== cur.generation) return { ok: false, reason: 'stale-generation' };
      // Keep the record with an expired heartbeat so the next grant continues the generation counter.
      write({ ...cur, heartbeat: 0 });
      return { ok: true, released: true };
    });
  } catch { return { ok: false, reason: 'busy' }; }
}
