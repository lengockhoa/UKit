// Small cross-process advisory file lock + owner-liveness helpers shared by the scheduler, the journal and the policy state.
// A lock is a file created with O_EXCL that records its owner's pid and process-start identity; it is reclaimed only when that
// owner is provably dead (or the pid was reused). Synchronous on purpose: the guarded sections are short read-modify-write steps.
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { processIdentity, processLiveness } from '../runtime/mission/hostproc.mjs';

let selfIdentity = null;
export function ownIdentity() { return (selfIdentity ||= processIdentity(process.pid) || { pid: process.pid, start: null, status: 'unknown' }); }

export function kill0(pid) { try { process.kill(pid, 0); return 'alive'; } catch (e) { return e?.code === 'ESRCH' ? 'dead' : 'alive'; } }
/** 'dead' | 'reused' | 'alive' | 'unknown' — verified identity when present, else signal-0 (only ESRCH proves death). */
export function ownerState(owner, probe) {
  if (!owner || !Number.isInteger(owner.pid)) return 'dead'; // unreadable/foreign record: not a live owner of anything
  if (owner.start) {
    const l = processLiveness({ pid: owner.pid, start: owner.start, status: 'verified' }, probe ? { probe } : undefined);
    if (l !== 'unknown') return l;
  }
  return kill0(owner.pid) === 'dead' ? 'dead' : 'unknown';
}

const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* no SharedArrayBuffer: spin is not worth it */ } };
const readOwner = (f) => { try { if (!fs.lstatSync(f).isFile()) return null; return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export const STALE_LOCK_MS = 30_000; // guarded sections last milliseconds: a lock this old is abandoned even if its pid was reused by a live process
function reclaim(lock, probe) {
  let lst;
  try { lst = fs.lstatSync(lock); } catch { return true; }
  const rec = readOwner(lock);
  if (rec === null) { if (Date.now() - lst.mtimeMs < 5000) return false; } // a writer may be mid-create
  else if (Date.now() - lst.mtimeMs < STALE_LOCK_MS) { const st = ownerState(rec.owner, probe); if (st !== 'dead' && st !== 'reused') return false; }
  const moved = `${lock}.reclaim-${process.pid}-${randomBytes(3).toString('hex')}`;
  try { fs.renameSync(lock, moved); } catch { return false; } // someone else won the race
  const now = readOwner(moved);
  if (rec !== null && JSON.stringify(now?.token ?? now?.owner) !== JSON.stringify(rec.token ?? rec.owner)) { try { fs.linkSync(moved, lock); } catch { /* replaced meanwhile */ } }
  try { fs.unlinkSync(moved); } catch { /* best effort */ }
  return true;
}

/** Run `fn` while holding `<file>.lock`. Throws an Error with code 'LOCK_TIMEOUT' when a live owner keeps it past `timeoutMs`. */
export function withFileLock(file, fn, { timeoutMs = 2000, probe = null } = {}) {
  const lock = `${file}.lock`;
  const deadline = Date.now() + timeoutMs;
  const token = randomBytes(6).toString('hex');
  const body = JSON.stringify({ owner: { pid: process.pid, start: ownIdentity().start }, token });
  for (;;) {
    let fd = null;
    try { fd = fs.openSync(lock, 'wx', 0o600); } catch (e) { if (e?.code !== 'EEXIST') throw e; }
    if (fd !== null) {
      try { fs.writeSync(fd, body); } finally { fs.closeSync(fd); }
      try { return fn(); } finally { if (readOwner(lock)?.token === token) { try { fs.unlinkSync(lock); } catch { /* gone */ } } }
    }
    if (reclaim(lock, probe)) continue;
    if (Date.now() >= deadline) throw Object.assign(new Error(`lock busy: ${lock}`), { code: 'LOCK_TIMEOUT' });
    sleepSync(5);
  }
}
