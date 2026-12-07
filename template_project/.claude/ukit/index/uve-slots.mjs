// UVE machine-wide coordination slots for heavy verification runs.
// Slot = file created with O_EXCL in ~/.ukit/uve/slots (override: UKIT_UVE_SLOTS_DIR).
// Never kills processes; only reclaims slots whose pid is dead on the same host.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export function slotsDir(env = process.env) {
  return env.UKIT_UVE_SLOTS_DIR || path.join(os.homedir(), '.ukit', 'uve', 'slots');
}

export function maxSlots({ env = process.env, cpus = os.cpus().length, freeMb = Math.round(os.freemem() / 1048576), perSlotMb = 2048 } = {}) {
  const fromEnv = Number.parseInt(env.UKIT_UVE_MAX_SLOTS, 10);
  if (Number.isFinite(fromEnv) && fromEnv >= 1) return fromEnv;
  const byCpu = Math.max(1, Math.floor(cpus / 4));
  const byMem = Math.max(1, Math.floor(freeMb / perSlotMb));
  return Math.min(byCpu, byMem);
}

export function isPidDead(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}

function readSlot(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function listSlots(dir) {
  try { return fs.readdirSync(dir).filter((n) => n.endsWith('.slot')).map((n) => path.join(dir, n)); } catch { return []; }
}

/** Remove slot files whose pid is dead and host matches. Returns number reclaimed. */
export function reclaimStale(dir, host = os.hostname()) {
  let n = 0;
  for (const file of listSlots(dir)) {
    const info = readSlot(file);
    if (!info || info.host !== host || !isPidDead(info.pid)) continue;
    try { fs.unlinkSync(file); n += 1; } catch { /* raced */ }
  }
  return n;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Try to acquire a slot. Resolves { ok:true, token, file, release() } or { ok:false, busy:true, ... } on timeout.
 */
export async function acquireSlot({ project = process.cwd(), timeoutMs = 600_000, pollMs = 500, env = process.env, cap = null, host = os.hostname(), pid = process.pid, installHandlers = true } = {}) {
  const dir = slotsDir(env);
  fs.mkdirSync(dir, { recursive: true });
  const limit = cap ?? maxSlots({ env });
  const deadline = Date.now() + timeoutMs;
  const token = crypto.randomBytes(12).toString('hex');
  for (;;) {
    reclaimStale(dir, host);
    for (let i = 0; i < limit; i += 1) {
      const file = path.join(dir, `slot-${i}.slot`);
      let fd;
      try { fd = fs.openSync(file, 'wx'); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
      try { fs.writeSync(fd, JSON.stringify({ pid, startedAt: new Date().toISOString(), project, host, token })); } finally { fs.closeSync(fd); }
      const handle = { ok: true, token, file, slot: i, release: () => releaseSlot(file, token) };
      if (installHandlers) installCleanup(handle);
      return handle;
    }
    if (Date.now() >= deadline) {
      const holders = listSlots(dir).map(readSlot).filter(Boolean).map((s) => ({ pid: s.pid, project: s.project, startedAt: s.startedAt }));
      return { ok: false, busy: true, waitedMs: timeoutMs, cap: limit, holders, detail: `UVE slots busy (${limit} max); held by ${holders.map((h) => h.pid).join(', ') || 'unknown'}` };
    }
    await sleep(Math.min(pollMs, Math.max(1, deadline - Date.now())));
  }
}

/** Remove the slot file only if its token matches ours. */
export function releaseSlot(file, token) {
  const info = readSlot(file);
  if (!info || info.token !== token) return false;
  try { fs.unlinkSync(file); return true; } catch { return false; }
}

function installCleanup(handle) {
  const onExit = () => { handle.release(); };
  const onSignal = (sig) => () => { handle.release(); process.removeAllListeners(sig); process.kill(process.pid, sig); };
  const sigint = onSignal('SIGINT');
  const sigterm = onSignal('SIGTERM');
  process.once('exit', onExit);
  process.once('SIGINT', sigint);
  process.once('SIGTERM', sigterm);
  const orig = handle.release;
  handle.release = () => {
    process.removeListener('exit', onExit);
    process.removeListener('SIGINT', sigint);
    process.removeListener('SIGTERM', sigterm);
    return orig();
  };
}
