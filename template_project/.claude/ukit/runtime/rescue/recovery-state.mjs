// recovery-state.mjs - recovery state machine (WP-R2): allowed-transition table, atomic tmp+rename
// under a lock, eventId dedupe ring, CONFLICT on stale `from`, epoch fencing, circuit breaker.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { withAsyncLock } from '../async-lock.mjs';

export const STATES = Object.freeze([
  'HEALTHY', 'PRESSURE', 'CHECKPOINTED', 'COMPACTING', 'COMPACT_FAILED', 'RECOVERING',
  'RECONSTRUCTED', 'ROLLOVER_PENDING', 'ROLLED_OVER', 'RESTORED', 'BLOCKED', 'PAUSED_OWNER_STOP',
]);
export const TERMINAL = Object.freeze(['BLOCKED', 'PAUSED_OWNER_STOP']);

const ACTIVE = STATES.filter((s) => !TERMINAL.includes(s));
export const TRANSITIONS = Object.freeze(Object.fromEntries(STATES.map((s) => {
  const base = {
    HEALTHY: ['PRESSURE', 'COMPACT_FAILED'],
    PRESSURE: ['CHECKPOINTED', 'HEALTHY'],
    CHECKPOINTED: ['COMPACTING'],
    COMPACTING: ['HEALTHY', 'COMPACT_FAILED'],
    COMPACT_FAILED: ['RECOVERING', 'COMPACTING', 'HEALTHY'],
    RECOVERING: ['RECONSTRUCTED', 'COMPACT_FAILED'],
    RECONSTRUCTED: ['ROLLOVER_PENDING', 'HEALTHY'],
    ROLLOVER_PENDING: ['ROLLED_OVER', 'COMPACT_FAILED'],
    ROLLED_OVER: ['RESTORED'],
    RESTORED: ['HEALTHY'],
    BLOCKED: [],
    PAUSED_OWNER_STOP: [],
  }[s];
  // Any live state may end in a terminal state (auth block, owner stop/cancel) and may observe a failure.
  const extra = ACTIVE.includes(s) ? ['BLOCKED', 'PAUSED_OWNER_STOP', ...(s === 'HEALTHY' ? [] : s === 'COMPACT_FAILED' ? [] : ['COMPACT_FAILED'])] : [];
  return [s, [...new Set([...base, ...extra])]];
})));

export const RING_SIZE = 64;
export const MAX_ATTEMPTS = 2;
export const BREAKER_FAILURES = 3;
export const BREAKER_WINDOW_MS = 15 * 60 * 1000;
export const BREAKER_OPEN_MS = 15 * 60 * 1000;
const ATTEMPT_STATES = new Set(['RECOVERING', 'ROLLOVER_PENDING']);
const LOCK_MS = 8000;

export function stateFile(root, missionId) {
  const base = path.join(root, '.ukit', 'storage');
  return missionId
    ? path.join(base, 'mission', String(missionId).replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^\.+$/, '_'), 'recovery.json')
    : path.join(base, 'rescue', 'recovery.json');
}

const fresh = () => ({ state: 'HEALTHY', epoch: 0, version: 0, ring: [], breaker: {}, history: [] });

export async function readState({ root, missionId }) {
  try {
    const raw = JSON.parse(await fsp.readFile(stateFile(root, missionId), 'utf8'));
    const base = fresh();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
    const merged = { ...base, ...raw };
    // A persisted explicit null / wrong-typed field must not survive the merge.
    if (typeof merged.state !== 'string') merged.state = base.state;
    if (!Number.isFinite(merged.epoch)) merged.epoch = base.epoch;
    if (!Number.isFinite(merged.version)) merged.version = base.version;
    if (!Array.isArray(merged.ring)) merged.ring = base.ring;
    if (!Array.isArray(merged.history)) merged.history = base.history;
    if (!merged.breaker || typeof merged.breaker !== 'object' || Array.isArray(merged.breaker)) merged.breaker = base.breaker;
    return merged;
  } catch { return fresh(); }
}

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data));
  await fsp.rename(tmp, file);
}

export function breakerStatus(st, fingerprint, now = Date.now()) {
  const b = st.breaker?.[fingerprint];
  if (!b) return { open: false, attempts: 0 };
  return { open: !!b.openUntil && b.openUntil > now, openUntil: b.openUntil || 0, attempts: b.attempts || 0 };
}

/**
 * transition({root, missionId?, from, to, eventId, reason, epoch?, fingerprint?, failure?, now?})
 * Returns {ok:true, state, applied, duplicate?} or {ok:false, code}:
 * INVALID | INVALID_TRANSITION | CONFLICT | STALE_EPOCH | BREAKER_OPEN | BUSY.
 */
export async function transition({ root, missionId, from, to, eventId, reason = '', epoch, fingerprint, failure = false, now = Date.now() } = {}) {
  if (!root || !STATES.includes(from) || !STATES.includes(to) || !eventId) return { ok: false, code: 'INVALID' };
  const file = stateFile(root, missionId);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const res = await withAsyncLock(file, { deadlineMs: LOCK_MS }, async () => {
    const st = await readState({ root, missionId });
    if (st.ring.includes(eventId)) return { ok: true, state: st.state, applied: false, duplicate: true };
    if (Number.isFinite(epoch) && epoch < st.epoch) return { ok: false, code: 'STALE_EPOCH', epoch: st.epoch };
    if (st.state !== from) return { ok: false, code: 'CONFLICT', current: st.state };
    if (!TRANSITIONS[from].includes(to)) return { ok: false, code: 'INVALID_TRANSITION' };
    if (fingerprint && ATTEMPT_STATES.has(to)) {
      const bs = breakerStatus(st, fingerprint, now);
      if (bs.open || bs.attempts >= MAX_ATTEMPTS) return { ok: false, code: 'BREAKER_OPEN', openUntil: bs.openUntil };
    }
    const next = { ...st, state: to, version: st.version + 1, updatedAt: now, reason: String(reason).slice(0, 120) };
    if (Number.isFinite(epoch)) next.epoch = epoch;
    next.ring = [...st.ring, eventId].slice(-RING_SIZE);
    next.history = [...(st.history || []), { at: now, from, to, eventId }].slice(-32);
    if (fingerprint) {
      const b = { attempts: 0, failures: [], ...(st.breaker[fingerprint] || {}) };
      if (ATTEMPT_STATES.has(to)) b.attempts += 1;
      if (failure) {
        b.failures = [...b.failures.filter((t) => now - t < BREAKER_WINDOW_MS), now];
        if (b.failures.length >= BREAKER_FAILURES) b.openUntil = now + BREAKER_OPEN_MS;
      }
      next.breaker = { ...st.breaker, [fingerprint]: b };
    }
    await writeAtomic(file, next);
    return { ok: true, state: to, applied: true, version: next.version };
  });
  return res.ok ? res.value : { ok: false, code: 'BUSY' };
}

/** Record a same-state failure for the breaker (no state change). Deduped by eventId. */
export async function recordFailure({ root, missionId, fingerprint, eventId, now = Date.now() } = {}) {
  if (!root || !fingerprint || !eventId) return { ok: false, code: 'INVALID' };
  const file = stateFile(root, missionId);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const res = await withAsyncLock(file, { deadlineMs: LOCK_MS }, async () => {
    const st = await readState({ root, missionId });
    if (st.ring.includes(eventId)) return { ok: true, applied: false, duplicate: true };
    const b = { attempts: 0, failures: [], ...(st.breaker[fingerprint] || {}) };
    b.failures = [...b.failures.filter((t) => now - t < BREAKER_WINDOW_MS), now];
    if (b.failures.length >= BREAKER_FAILURES) b.openUntil = now + BREAKER_OPEN_MS;
    await writeAtomic(file, { ...st, ring: [...st.ring, eventId].slice(-RING_SIZE), breaker: { ...st.breaker, [fingerprint]: b } });
    return { ok: true, applied: true, open: !!b.openUntil && b.openUntil > now };
  });
  return res.ok ? res.value : { ok: false, code: 'BUSY' };
}
