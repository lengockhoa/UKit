// Code Mode scheduler: cross-process execution slots + registry of native child processes.
// Slots are files created atomically (link/`wx`) in an os.tmpdir() directory owned by the user; a slot records its owner's pid
// and process-start identity, and is reclaimed only when that owner is provably dead (or the pid was reused). Waiting uses
// fs.watch + a backed-off timer, never a busy loop. Child sweeping touches only pids this runtime registered, and only when
// the registering server is gone and the child's identity still matches.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { processIdentity, processLiveness } from '../runtime/mission/hostproc.mjs';
import { kill0, ownIdentity, ownerState } from './filelock.mjs';
import { storageDir } from './policy.mjs';
import { NATIVE_BINARY_NAME } from './native-bridge.mjs';

const MiB = 1024 * 1024;
const MAX_SLOTS = 32;
const MAX_CHILD_RECORDS = 256;
const uid = () => { try { return os.userInfo().uid; } catch { return 'u'; } };
export const slotDirFor = () => path.join(os.tmpdir(), `ukit-codemode-slots-${uid()}`);
const safe = (s) => String(s ?? '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
const projectHash = (root) => createHash('sha256').update(String(root)).digest('hex').slice(0, 10);

/** min(maxConcurrent, max(1, floor(cpus/2)), memory-based). Memory: one slot per 256 MiB free, at least 1. */
export function adaptiveLimit({ maxConcurrent = 4, cpus = os.cpus().length, freemem = os.freemem(), loadavg = null } = {}) {
  const byCpu = Math.max(1, Math.floor((cpus || 1) / 2));
  const byMem = Math.max(1, Math.floor(freemem / (256 * MiB)));
  const base = Math.max(1, Math.min(Math.max(1, Math.floor(maxConcurrent)), byCpu, byMem, MAX_SLOTS));
  // Host load: a one-minute load above the core count halves the limit; above twice the core count it drops to one.
  // (os.loadavg() is always [0,0,0] on Windows, which simply never triggers this.)
  const load1 = Number.isFinite(loadavg) ? loadavg : (os.loadavg()[0] ?? 0);
  const c = Math.max(1, cpus || 1);
  if (load1 > 2 * c) return 1;
  if (load1 > c) return Math.max(1, Math.floor(base / 2));
  return base;
}

export { ownerState };

// Records are read only when they are regular files: a symlink planted in a runtime directory is never followed.
const readJson = (f) => { try { if (!fs.lstatSync(f).isFile()) return null; return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const FILE_MODE = 0o600; const DIR_MODE = 0o700; // owner-only runtime artifacts (POSIX; Windows ignores modes)
/** mkdir -p with owner-only mode; an existing directory that is a symlink or not ours is refused, and a loose mode is tightened. */
function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  if (process.platform === 'win32') return;
  const st = fs.lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory() || (typeof process.getuid === 'function' && st.uid !== process.getuid())) throw schedErr('internal', 'runtime directory is not private to this user');
  if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, DIR_MODE);
}
function exclusiveWrite(file, obj) {
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj), { mode: FILE_MODE, flag: 'wx' });
    try { fs.linkSync(tmp, file); return true; } catch (e) {
      if (e.code === 'EEXIST') return false;
      const fd = fs.openSync(file, 'wx', FILE_MODE); // filesystems without hard links
      try { fs.writeSync(fd, JSON.stringify(obj)); } finally { fs.closeSync(fd); }
      return true;
    }
  } catch (e) { if (e.code === 'EEXIST') return false; throw e; } finally { try { fs.unlinkSync(tmp); } catch { /* gone */ } }
}

const schedErr = (code, message) => Object.assign(new Error(message), { code, category: code });
const held = new Set();
let exitHooked = false;
function hookExit() {
  if (exitHooked) return; exitHooked = true;
  process.on('exit', () => { for (const f of held) { try { fs.unlinkSync(f); } catch { /* best effort */ } } });
}


function reclaimIfStale(dir, name, probe) {
  const f = path.join(dir, name);
  let lst;
  try { lst = fs.lstatSync(f); } catch { return true; }
  if (lst.isSymbolicLink()) { try { fs.unlinkSync(f); return true; } catch { return false; } } // removes the link itself, never its target
  const rec = readJson(f);
  if (rec === null) { // empty/corrupt: a writer may be mid-link; only old files are reclaimed
    if (Date.now() - lst.mtimeMs < 5000) return false;
  } else {
    const st = ownerState(rec.owner, probe);
    if (st !== 'dead' && st !== 'reused') return false;
  }
  const moved = `${f}.reclaim-${process.pid}-${randomBytes(3).toString('hex')}`;
  try { fs.renameSync(f, moved); } catch { return false; } // someone else won the race
  const again = readJson(moved);
  if (rec !== null && JSON.stringify(again?.owner) !== JSON.stringify(rec.owner)) { try { fs.linkSync(moved, f); } catch { /* replaced meanwhile */ } }
  try { fs.unlinkSync(moved); } catch { /* best effort */ }
  return true;
}

function snapshot(dir, probe) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => /^slot-\d+\.json$/.test(n)); } catch { /* absent */ }
  const live = [];
  for (const n of names) if (!reclaimIfStale(dir, n, probe)) live.push(n);
  return live;
}

/**
 * Wait for a free slot. Options: projectRoot, executionId, deadlineAt (epoch ms), signal (AbortSignal), maxConcurrent;
 * test seams: slotDir, limit, owner ({pid,start}), probe (liveness probe for hostproc), now().
 * Rejects with code 'timeout' when the deadline passes and 'cancelled' on abort. Resolves {slot, release()}.
 */
export async function acquireSlot({ projectRoot = '', executionId = '', deadlineAt = Infinity, signal = null, maxConcurrent = 4, slotDir = null, limit = null, owner = null, probe = null, now = Date.now } = {}) {
  const dir = slotDir || slotDirFor();
  ensurePrivateDir(dir);
  const me = owner || { pid: process.pid, start: ownIdentity().start };
  const token = randomBytes(8).toString('hex');
  let delay = 25;
  // In-process FIFO: waiters of this process take a free slot in arrival order. Without it a poller whose backoff has grown to 500 ms
  // keeps losing to fresh arrivals that find the slot the instant it frees (seen as "no execution slot (timeout)" on a 1-slot host).
  const q = waitQueue(dir); const ticket = { token }; q.push(ticket);
  try {
  for (;;) {
    if (signal?.aborted) throw schedErr('cancelled', 'cancelled');
    if (now() >= deadlineAt) throw schedErr('timeout', 'timeout');
    const max = limit || adaptiveLimit({ maxConcurrent });
    const live = q[0] === ticket ? snapshot(dir, probe) : null;
    if (live && live.length < max) {
      for (let i = 0; i < max; i += 1) {
        const name = `slot-${i}.json`;
        if (live.includes(name)) continue;
        const file = path.join(dir, name);
        if (exclusiveWrite(file, { owner: me, token, executionId: safe(executionId), project: projectHash(projectRoot), at: now() })) {
          hookExit(); held.add(file);
          let released = false;
          return {
            slot: i,
            release() {
              if (released) return; released = true; held.delete(file);
              const cur = readJson(file);
              if (cur?.token === token) { try { fs.unlinkSync(file); } catch { /* already gone */ } }
              notify(dir);
            },
          };
        }
      }
    }
    await waitForChange(dir, Math.min(delay, Math.max(1, deadlineAt - now())), signal);
    delay = Math.min(POLL_CAP_MS, Math.ceil(delay * 1.6) + Math.floor(Math.random() * 10));
  }
  } finally {
    const at = q.indexOf(ticket); if (at !== -1) q.splice(at, 1);
    if (q.length === 0) queues.delete(dir);
    notify(dir); // the next waiter in line re-checks now
  }
}

export const WATCH_DIR = process.platform !== 'darwin';
const POLL_CAP_MS = WATCH_DIR ? 500 : 100; // without a directory watcher, cross-process releases are noticed by polling
const queues = new Map(); // slot dir -> FIFO of this process's waiters
const wakers = new Map(); // slot dir -> Set of in-process wake callbacks
const waitQueue = (dir) => { let q = queues.get(dir); if (!q) { q = []; queues.set(dir, q); } return q; };
function notify(dir) { const w = wakers.get(dir); if (w) for (const f of [...w]) f(); }

/** Resolve on a directory event, the timeout, or abort — whichever comes first; never spins. */
function waitForChange(dir, ms, signal) {
  return new Promise((resolve) => {
    let watcher = null; let timer = null;
    let set = wakers.get(dir); if (!set) { set = new Set(); wakers.set(dir, set); }
    const done = () => { clearTimeout(timer); set.delete(done); if (set.size === 0) wakers.delete(dir); try { watcher?.close(); } catch { /* closed */ } signal?.removeEventListener?.('abort', done); resolve(); };
    set.add(done);
    timer = setTimeout(done, ms);
    signal?.addEventListener?.('abort', done, { once: true });
    // macOS: fs.watch is libuv FSEvents, which leaks a CFString/CFArray pair per watcher (measured with MallocStackLogging: uv__cf_loop_cb,
    // ~1.7 KB of resident memory per contended run). Darwin polls instead (release is also signalled in-process through notify()).
    if (WATCH_DIR) { try { watcher = fs.watch(dir, { persistent: false }, done); watcher.on('error', done); } catch { /* timer only */ } }
  });
}

// ---- child registry ----
const childDir = (projectRoot) => path.join(storageDir(projectRoot), 'children');
const childFile = (projectRoot, executionId, pid) => path.join(childDir(projectRoot), `${safe(executionId)}.${pid}.json`);

/** Record a native child this runtime started (pid + start identity) and its parent server, so a later sweep can prove it orphaned. */
export function registerChild({ projectRoot, executionId, pid, parent = null, match = NATIVE_BINARY_NAME, identity = processIdentity }) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    fs.mkdirSync(childDir(projectRoot), { recursive: true, mode: DIR_MODE });
    const names = fs.readdirSync(childDir(projectRoot));
    if (names.length >= MAX_CHILD_RECORDS) return false;
    const child = identity(pid); const par = parent || ownIdentity();
    fs.writeFileSync(childFile(projectRoot, executionId, pid), JSON.stringify({
      v: 1, executionId: safe(executionId), pid, start: child?.start || null, parent: { pid: par.pid, start: par.start || null }, match, at: Date.now(),
    }), { mode: FILE_MODE });
    return true;
  } catch { return false; }
}
export function unregisterChild({ projectRoot, executionId, pid }) {
  try { fs.unlinkSync(childFile(projectRoot, executionId, pid)); return true; } catch { return false; }
}

function commandOf(pid, platform) {
  try {
    if (platform === 'win32') {
      const r = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 3000, windowsHide: true });
      return r.status === 0 ? r.stdout : null;
    }
    const r = spawnSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 });
    return r.status === 0 ? r.stdout : null;
  } catch { return null; }
}

function killTree(pid, platform, signalFn) {
  if (platform === 'win32') { try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { timeout: 5000, windowsHide: true }); } catch { /* best effort */ } return; }
  for (const target of [-pid, pid]) { try { signalFn(target, 'SIGKILL'); } catch { /* ESRCH: already gone */ } }
}

/**
 * Kill only children recorded by this runtime whose registering server is gone AND whose identity still matches
 * (verified start time, else the command line contains the recorded marker). Unknown is never treated as dead.
 * Returns {scanned, killed, gone, skipped}.
 */
export async function sweepOrphans({ projectRoot, platform = process.platform, probe = null, command = commandOf, signalFn = process.kill.bind(process), confirmMs = 500 } = {}) {
  const out = { scanned: 0, killed: 0, gone: 0, skipped: 0 };
  let names = [];
  try { names = fs.readdirSync(childDir(projectRoot)).filter((n) => n.endsWith('.json')); } catch { return out; }
  for (const n of names.slice(0, MAX_CHILD_RECORDS)) {
    const f = path.join(childDir(projectRoot), n);
    const rec = readJson(f);
    out.scanned += 1;
    if (!rec || !Number.isInteger(rec.pid) || !rec.parent) { try { fs.unlinkSync(f); } catch { /* gone */ } out.gone += 1; continue; }
    const parent = ownerState(rec.parent, probe);
    if (parent !== 'dead' && parent !== 'reused') { out.skipped += 1; continue; } // server alive or unprovable: leave its children alone
    let child = rec.start ? processLiveness({ pid: rec.pid, start: rec.start, status: 'verified' }, probe ? { probe } : undefined) : 'unknown';
    if (child === 'unknown') { // no verified start time (Windows, failed probe): fall back to existence + command marker
      if (kill0(rec.pid) === 'dead') child = 'dead';
      else { const cmd = command(rec.pid, platform); child = cmd && rec.match && cmd.includes(rec.match) ? 'alive' : 'reused'; }
    }
    if (child === 'dead' || child === 'reused') { try { fs.unlinkSync(f); } catch { /* gone */ } out.gone += 1; continue; }
    killTree(rec.pid, platform, signalFn);
    await new Promise((r) => setTimeout(r, Math.min(confirmMs, 100)));
    try { fs.unlinkSync(f); } catch { /* gone */ }
    out.killed += 1;
  }
  return out;
}

// ---- cross-process write-target lock ----
// Two lanes (separate processes) must not write the same target at once. A lock is a file created atomically in the project's
// codemode storage, named by the sha256 of the real target path; it is reclaimed only when its owner is provably dead.
const lockDir = (projectRoot) => path.join(storageDir(projectRoot), 'write-locks');
const MAX_WRITE_LOCKS = 256;

/** -> {release()} when acquired, or null when another live run holds the target (callers fail the write, never wait). Never throws. */
/**
 * One key per physical file: the native real path when it exists (expands Windows 8.3 names), and case-folded on the
 * usually case-insensitive Windows/macOS volumes. Over-locking two distinct spellings is safe; under-locking is not.
 */
export function writeLockKey(target) {
  let p = path.resolve(String(target));
  try { p = fs.realpathSync.native(p); } catch { /* new file: keep the resolved path */ }
  return process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p;
}
export function acquireWriteLock({ projectRoot, target, executionId = '', probe = null } = {}) {
  try {
    const dir = lockDir(projectRoot);
    ensurePrivateDir(dir);
    const name = `w-${createHash('sha256').update(writeLockKey(target)).digest('hex').slice(0, 24)}.json`;
    const file = path.join(dir, name);
    if (fs.readdirSync(dir).length >= MAX_WRITE_LOCKS) return null;
    const token = randomBytes(8).toString('hex');
    const rec = { owner: { pid: process.pid, start: ownIdentity().start }, token, executionId: safe(executionId), at: Date.now() };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (exclusiveWrite(file, rec)) {
        held.add(file); hookExit();
        let released = false;
        return { file, release() { if (released) return; released = true; held.delete(file); if (readJson(file)?.token === token) { try { fs.unlinkSync(file); } catch { /* gone */ } } } };
      }
      if (!reclaimIfStale(dir, name, probe)) return null; // a live owner holds it
    }
    return null;
  } catch { return null; }
}
