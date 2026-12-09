// V5-08: session-level controller lease for the mission scheduler. One session holds a renewable lease with a generation
// number; every takeover (expired lease, other session) bumps the generation, so a stale controller is fenced.
//   acquireController({projectRoot, missionId, sessionKey, ttlMs?, now?, generation?})
//       -> {ok:true, generation, tookOver?, refreshed?} | {ok:false, reason:'controller-held'|'stale-generation'|'busy', holder?}
//   guardController(...same)  -> {ok:true, enforced:false} when no lease was ever taken (opt-in: other flows unchanged),
//       otherwise exactly acquireController (the holder renews, an expired lease is taken over, an active foreign lease refuses).
//   renewController / releaseController / controllerStatus.
// Same semantics as the task-claim lease in resumable-run.mjs (TTL heartbeat + generation fence), kept in its own file under
// the mission dir: the task-claim registry feeds `agents:none-running`, which a controller lease must not count toward.
import fs from 'node:fs';
import path from 'node:path';
import { withAsyncLock } from '../async-lock.mjs';
import { missionDir, writeJsonAtomicFile } from './store.mjs';

export const CONTROLLER_TTL_MS = 15 * 60 * 1000;
const file = (projectRoot, missionId) => path.join(missionDir(projectRoot, missionId), 'controller.json');
const read = (f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && typeof j === 'object' ? j : null; } catch { return null; } };
const active = (l, now) => Number.isFinite(l?.heartbeat) && Number.isFinite(l?.ttlMs) && now - l.heartbeat <= l.ttlMs;
const holderOf = (l) => ({ owner: l.owner, generation: l.generation, heartbeat: l.heartbeat, ttlMs: l.ttlMs });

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

export async function acquireController({ projectRoot, missionId, sessionKey, ttlMs = CONTROLLER_TTL_MS, now = Date.now(), generation = null } = {}) {
  if (!projectRoot || !missionId || !sessionKey) return { ok: false, reason: 'invalid' };
  try {
    return await mutate(projectRoot, missionId, (cur, write) => {
      if (cur && active(cur, now) && cur.owner !== sessionKey) return { ok: false, reason: 'controller-held', holder: holderOf(cur) };
      if (cur && cur.owner === sessionKey && active(cur, now)) {
        if (generation !== null && Number(generation) !== cur.generation) return { ok: false, reason: 'stale-generation', holder: holderOf(cur) };
        write({ ...cur, heartbeat: now });
        return { ok: true, generation: cur.generation, refreshed: true };
      }
      // No lease, or an expired one (this session's own too): a new grant always bumps the fencing generation.
      if (generation !== null && cur && Number(generation) !== cur.generation) return { ok: false, reason: 'stale-generation', holder: holderOf(cur) };
      const next = { owner: sessionKey, generation: (Number(cur?.generation) || 0) + 1, acquiredAt: now, heartbeat: now, ttlMs: Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : CONTROLLER_TTL_MS };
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
    return await mutate(projectRoot, missionId, (cur) => {
      if (!cur) return { ok: true, released: false };
      if (cur.owner !== sessionKey) return { ok: false, reason: 'not-holder' };
      if (generation !== null && Number(generation) !== cur.generation) return { ok: false, reason: 'stale-generation' };
      // Keep the record with an expired heartbeat so the next grant continues the generation counter.
      fs.writeFileSync(file(projectRoot, missionId), `${JSON.stringify({ ...cur, heartbeat: 0 })}\n`);
      return { ok: true, released: true };
    });
  } catch { return { ok: false, reason: 'busy' }; }
}
