// lease.mjs - rollover lease with epoch fencing (WP-R2). A writer holding an older epoch is rejected.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { withAsyncLock } from '../async-lock.mjs';

export const LEASE_TTL_MS = 10 * 60 * 1000;
const LOCK_MS = 5000;

export function leasePath(root) { return path.join(root, '.ukit', 'storage', 'rescue', 'lease.json'); }

export async function readLease(root) {
  try { return JSON.parse(await fsp.readFile(leasePath(root), 'utf8')); } catch { return null; }
}

async function writeAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data));
  await fsp.rename(tmp, file);
}

async function locked(root, fn) {
  const file = leasePath(root);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const r = await withAsyncLock(file, { deadlineMs: LOCK_MS }, fn);
  return r.ok ? r.value : { ok: false, code: 'BUSY' };
}

export function acquire({ root, holderSessionId, now = Date.now(), ttlMs = LEASE_TTL_MS }) {
  return locked(root, async () => {
    const cur = await readLease(root);
    const live = cur && cur.expiresAt > now;
    if (live && cur.holderSessionId !== holderSessionId) return { ok: false, code: 'HELD', epoch: cur.epoch, holderSessionId: cur.holderSessionId };
    const epoch = live ? cur.epoch : (cur?.epoch || 0) + 1;
    const lease = { holderSessionId, epoch, expiresAt: now + ttlMs, acquiredAt: live ? cur.acquiredAt : now };
    await writeAtomic(leasePath(root), lease);
    return { ok: true, epoch, expiresAt: lease.expiresAt };
  });
}

export function renew({ root, holderSessionId, epoch, now = Date.now(), ttlMs = LEASE_TTL_MS }) {
  return locked(root, async () => {
    const cur = await readLease(root);
    if (!cur || cur.epoch !== epoch || cur.holderSessionId !== holderSessionId) return { ok: false, code: 'STALE_EPOCH', epoch: cur?.epoch ?? 0 };
    if (cur.expiresAt <= now) return { ok: false, code: 'EXPIRED', epoch: cur.epoch };
    await writeAtomic(leasePath(root), { ...cur, expiresAt: now + ttlMs });
    return { ok: true, epoch, expiresAt: now + ttlMs };
  });
}

export function release({ root, holderSessionId, epoch, now = Date.now() }) {
  return locked(root, async () => {
    const cur = await readLease(root);
    if (!cur || cur.epoch !== epoch || cur.holderSessionId !== holderSessionId) return { ok: false, code: 'STALE_EPOCH', epoch: cur?.epoch ?? 0 };
    // Keep the epoch (monotonic) but expire the lease.
    await writeAtomic(leasePath(root), { ...cur, expiresAt: now, releasedAt: now });
    return { ok: true };
  });
}

// Fencing check for writers: true only when epoch is the current one.
export async function isCurrentEpoch(root, epoch) {
  const cur = await readLease(root);
  return !!cur && cur.epoch === epoch;
}
