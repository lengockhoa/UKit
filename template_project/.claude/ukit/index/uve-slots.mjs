// UVE machine-wide coordinator for heavy verification runs (single file-based mechanism, no daemon).
// Layout under slotsDir (default ~/.ukit/uve/slots, override UKIT_UVE_SLOTS_DIR):
//   slot-N.slot   active lease record (O_EXCL)       queue/*.q   waiting tickets (FIFO + bounded priority boost)
//   res-<hex>.res exclusive resource lease            state.json  consecutive-boost counter, last granted project
//   rss-history.json per-key high-water RSS telemetry (separate from any cache)   metrics.jsonl  per-lease metrics
// Lease record fields: pid, procStart, host, project(+projectId), priority, memEstimateMb, kind,
// exclusiveResources[], queuedAt, startedAt, token. The Rust kernel can adopt this same JSON format later.
// Never kills processes. Stale reclaim only after ownership verification: same host AND
// (pid dead OR pid alive with a different process start time = pid reuse).
// Windows/Linux paths are unit-tested with injected readers only: execution UNVERIFIED on those OSes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const PRIORITIES = { normal: 0, release: 1, urgent: 2 };
export const KINDS = ['cpu', 'mem', 'io', 'external-wait'];
export const DEFAULT_MEM_ESTIMATE_MB = 2048; // conservative default for unknown tests

export function slotsDir(env = process.env) {
  return env.UKIT_UVE_SLOTS_DIR || path.join(os.homedir(), '.ukit', 'uve', 'slots');
}

// The memory term uses the same reader as admission (readMemory: vm_stat on macOS, cgroup on Linux). os.freemem()
// on macOS excludes inactive/purgeable pages (one informal reading: under 1 GB on an idle 24 GB machine), which can force
// cap 1 and make the cap differ between processes. Hypothesis for the 5.1.10 contention run (N=2 under cap 2 still queued
// 9.9 s / 11.5 s in 2 of 3 reps); this change makes a flip less likely, it is not yet re-measured.
export function maxSlots({ env = process.env, cpus = os.cpus().length, freeMb = null, perSlotMb = 2048, memory = () => readMemory() } = {}) {
  const fromEnv = Number.parseInt(env.UKIT_UVE_MAX_SLOTS, 10);
  if (Number.isFinite(fromEnv) && fromEnv >= 1) return fromEnv;
  if (freeMb == null) { try { freeMb = memory().availableMb; } catch { freeMb = Math.round(os.freemem() / 1048576); } }
  const byCpu = Math.max(1, Math.floor(cpus / 4));
  const byMem = Math.max(1, Math.floor(freeMb / perSlotMb));
  return Math.min(byCpu, byMem);
}

// ---------------------------------------------------------------- process identity

export function isPidDead(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}

/** Parse the starttime field (22) out of /proc/<pid>/stat text. */
export function parseProcStat(text) {
  const rest = String(text).slice(String(text).lastIndexOf(')') + 2).split(' ');
  return rest[19] || null;
}

/** Opaque process start-time token for pid, or null when unobservable (then only dead-pid reclaim applies). */
export function procStartTime(pid, { platform = process.platform, readFile = (f) => fs.readFileSync(f, 'utf8'), exec = (c, a) => execFileSync(c, a, { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }) } = {}) {
  try {
    if (platform === 'linux') return parseProcStat(readFile(`/proc/${pid}/stat`));
    if (platform === 'darwin') return exec('ps', ['-o', 'lstart=', '-p', String(pid)]).trim() || null;
  } catch { /* unobservable */ }
  return null;
}

let ownStart;
const ownProcStart = () => (ownStart === undefined ? (ownStart = procStartTime(process.pid)) : ownStart);

/** True when the lease owner is provably gone: dead pid, or live pid whose start time differs (pid reuse). */
export function ownerGone(info, { host = os.hostname(), startOf = procStartTime } = {}) {
  if (!info || info.host !== host) return false;
  if (isPidDead(info.pid)) return true;
  if (info.procStart) {
    const cur = startOf(info.pid);
    return Boolean(cur) && cur !== info.procStart;
  }
  return false;
}

// ---------------------------------------------------------------- memory budget

export function parseVmStat(text) {
  const size = Number(/page size of (\d+) bytes/.exec(text)?.[1]) || 4096;
  const pages = (label) => Number(new RegExp(`${label}:\\s+(\\d+)`).exec(text)?.[1]) || 0;
  const avail = pages('Pages free') + pages('Pages inactive') + pages('Pages speculative') + pages('Pages purgeable');
  return Math.round((avail * size) / 1048576);
}

function pressureFromLevel(level) {
  if (!Number.isFinite(level)) return 'normal';
  return level <= 10 ? 'critical' : level <= 25 ? 'warn' : 'normal';
}

const num = (s) => { const t = String(s).trim(); return /^\d+$/.test(t) ? Number(t) : null; };

/** cgroup available MB from file readers (v2 first, then v1); null when no finite limit. */
export function cgroupAvailableMb(readFile = (f) => fs.readFileSync(f, 'utf8')) {
  const tryRead = (f) => { try { return readFile(f); } catch { return null; } };
  const pairs = [['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory.current', 'v2'], ['/sys/fs/cgroup/memory/memory.limit_in_bytes', '/sys/fs/cgroup/memory/memory.usage_in_bytes', 'v1']];
  for (const [limF, useF, version] of pairs) {
    const lim = tryRead(limF); const use = tryRead(useF);
    if (lim == null || use == null) continue;
    const limit = num(lim); const used = num(use);
    if (limit == null || used == null) continue; // "max" => unlimited
    if (limit >= 2 ** 60) continue; // v1 "unlimited" sentinel
    return { availableMb: Math.max(0, Math.round((limit - used) / 1048576)), version };
  }
  return null;
}

/** Read memory state: { availableMb, source, pressure: normal|warn|critical }. All readers injectable. */
export function readMemory({ platform = process.platform, freemem = () => os.freemem(), readFile, exec = (c, a) => execFileSync(c, a, { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }) } = {}) {
  const hostMb = Math.round(freemem() / 1048576);
  if (platform === 'darwin') {
    try {
      const availableMb = parseVmStat(exec('vm_stat', []));
      let pressure = 'normal';
      try { pressure = pressureFromLevel(Number(exec('sysctl', ['-n', 'kern.memorystatus_level']).trim())); } catch { /* optional */ }
      if (availableMb > 0) return { availableMb, source: 'vm_stat', pressure };
    } catch { /* fall through */ }
  }
  if (platform === 'linux') {
    const cg = cgroupAvailableMb(readFile);
    if (cg) return { availableMb: Math.min(cg.availableMb, hostMb), source: `cgroup-${cg.version}`, pressure: 'normal' };
  }
  return { availableMb: hostMb, source: 'os.freemem', pressure: 'normal' };
}

/** Admission decision under memory pressure: refuse (never kill). */
export function memoryAdmits(mem, memEstimateMb, reserveMb = 512) {
  if (mem.pressure === 'critical') return { ok: false, reason: `memory pressure critical (${mem.source})` };
  const need = memEstimateMb + (mem.pressure === 'warn' ? reserveMb * 2 : reserveMb);
  if (mem.availableMb < need) return { ok: false, reason: `available ${mem.availableMb} MB < needed ${need} MB (${mem.source})` };
  return { ok: true };
}

// ---------------------------------------------------------------- RSS telemetry

const telemetryFile = (env) => path.join(slotsDir(env), 'rss-history.json');

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }

export function recordRss(key, peakMb, { env = process.env, keep = 10 } = {}) {
  if (!key || !Number.isFinite(peakMb) || peakMb <= 0) return false;
  try {
    fs.mkdirSync(slotsDir(env), { recursive: true });
    const h = readJson(telemetryFile(env), {});
    h[key] = [...(h[key] || []), Math.round(peakMb)].slice(-keep);
    fs.writeFileSync(telemetryFile(env), `${JSON.stringify(h)}\n`);
    return true;
  } catch { return false; }
}

/** Predicted MB: max of recent high-water samples +20 %; unknown key => conservative default. */
export function predictMemMb(key, { env = process.env, defaultMb = DEFAULT_MEM_ESTIMATE_MB } = {}) {
  const s = readJson(telemetryFile(env), {})[key];
  return Array.isArray(s) && s.length ? Math.ceil(Math.max(...s) * 1.2) : defaultMb;
}

// ---------------------------------------------------------------- queue / fairness

const rank = (p) => PRIORITIES[p] ?? 0;
const byAge = (a, b) => a.queuedAt - b.queuedAt || String(a.ticket).localeCompare(String(b.ticket));

/**
 * Pure: pick the next waiter. FIFO within priority; release/urgent jump ahead, but after
 * `maxBoosts` consecutive jumps the oldest waiter is admitted (starvation-free). Within one priority projects take turns: a waiter of
 * the project that was granted last lets the oldest waiter of another project go first, once (then the last project is another one).
 */
export function pickNext(queue, { maxBoosts = 3, consecutiveBoosts = 0, lastProject = null } = {}) {
  if (!queue.length) return null;
  const sorted = [...queue].sort(byAge);
  if (consecutiveBoosts >= maxBoosts) return sorted[0];
  const first = sorted.reduce((best, e) => (rank(e.priority) > rank(best.priority) ? e : best), sorted[0]);
  if (lastProject == null || first.project !== lastProject) return first;
  return sorted.find((e) => rank(e.priority) === rank(first.priority) && e.project !== lastProject) ?? first;
}

const dirs = (dir) => ({ queue: path.join(dir, 'queue'), state: path.join(dir, 'state.json') });
const listBy = (d, ext) => { try { return fs.readdirSync(d).filter((n) => n.endsWith(ext)).map((n) => path.join(d, n)); } catch { return []; } };
const listSlots = (dir) => listBy(dir, '.slot');
const readSlot = (file) => readJson(file, null);
const resFile = (dir, name) => path.join(dir, `res-${Buffer.from(String(name)).toString('hex')}.res`);

/** Remove slot/queue/resource records whose owner is provably gone. Returns number reclaimed. */
export function reclaimStale(dir, host = os.hostname(), startOf = procStartTime) {
  let n = 0;
  const memo = new Map(); // one ps/proc lookup per pid per sweep
  const startOfOnce = (pid) => { if (!memo.has(pid)) memo.set(pid, startOf(pid)); return memo.get(pid); };
  const files = [...listSlots(dir), ...listBy(path.join(dir, 'queue'), '.q'), ...listBy(dir, '.res')];
  for (const file of files) {
    if (!ownerGone(readSlot(file), { host, startOf: startOfOnce })) continue;
    try { fs.unlinkSync(file); n += 1; } catch { /* raced */ }
  }
  return n;
}

// KEEP (test-only export): only coverage of the queued-work cancel contract (uveCoordinator.test.js).
/** Remove only the queue entry with this ticket (queued-work cancel). */
export function cancelQueued(dir, ticket) {
  const file = path.join(dirs(dir).queue, `${ticket}.q`);
  try { fs.unlinkSync(file); return true; } catch { return false; }
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Acquire a slot (fair, memory-aware). Resolves { ok:true, token, file, slot, release(), metrics() } or
 * { ok:false, busy:true|cancelled:true, ... }. Optional: priority, memEstimateMb, kind, exclusiveResources,
 * projectId, signal (AbortSignal cancels only this caller's queue entry), now/sleep (injectable clock),
 * memory (injectable () => readMemory result), startOf (injectable process-start reader).
 */
export async function acquireSlot({
  project = process.cwd(), projectId = project, timeoutMs = 600_000, pollMs = 500, env = process.env, cap = null,
  host = os.hostname(), pid = process.pid, installHandlers = true, priority = 'normal', memEstimateMb = DEFAULT_MEM_ESTIMATE_MB,
  kind = 'cpu', exclusiveResources = [], maxBoosts = 3, signal = null, now = Date.now, sleep = defaultSleep,
  memory = () => readMemory(), startOf = procStartTime, procStart = pid === process.pid ? ownProcStart() : startOf(pid),
} = {}) {
  const dir = slotsDir(env);
  const { queue: qdir, state: stateFile } = dirs(dir);
  fs.mkdirSync(qdir, { recursive: true });
  const limit = cap ?? maxSlots({ env });
  const prio = priority in PRIORITIES ? priority : 'normal';
  const k = KINDS.includes(kind) ? kind : 'cpu';
  const token = crypto.randomBytes(12).toString('hex');
  const queuedAt = now();
  const deadline = queuedAt + timeoutMs;
  const ticket = `${String(queuedAt).padStart(15, '0')}-${token}`;
  const ticketFile = path.join(qdir, `${ticket}.q`);
  const base = { pid, procStart, host, project, projectId, priority: prio, memEstimateMb, kind: k, exclusiveResources, queuedAt };
  fs.writeFileSync(ticketFile, JSON.stringify({ ...base, ticket, token }));
  const contention = { queue: 0, memory: 0, slots: 0, resource: 0 };
  const leave = () => { try { fs.unlinkSync(ticketFile); } catch { /* gone */ } };
  let lastReason = '';
  const first = () => {
    const st = readJson(stateFile, {});
    const waiters = listBy(qdir, '.q').map(readSlot).filter(Boolean);
    return pickNext(waiters, { maxBoosts, consecutiveBoosts: st.consecutiveBoosts || 0, lastProject: st.lastProject ?? null })?.ticket === ticket;
  };
  try {
    for (;;) {
      if (signal?.aborted) { leave(); return { ok: false, cancelled: true, ticket, detail: 'cancelled while queued' }; }
      reclaimStale(dir, host, startOf);
      let blocked = null;
      if (!first()) { blocked = 'queue'; lastReason = 'waiting behind queue head'; }
      // The memory term throttles concurrency: it applies only while another UKit lease runs. With no lease held,
      // waiting cannot free memory UKit owns, so a small machine/container (available < estimate + reserve) would starve
      // every job until timeout. Critical OS pressure still blocks (it is transient and reported by the OS).
      if (!blocked) {
        const mem = memory();
        const adm = listSlots(dir).length > 0 || mem.pressure === 'critical' ? memoryAdmits(mem, memEstimateMb) : { ok: true };
        if (!adm.ok) { blocked = 'memory'; lastReason = adm.reason; }
      }
      // Reading the memory state can take seconds on a busy machine: somebody more urgent may stand in the queue by now.
      if (!blocked && !first()) { blocked = 'queue'; lastReason = 'waiting behind queue head'; }
      if (!blocked) {
        const got = tryGrant();
        if (got.ok) return got.handle;
        blocked = got.blocked; lastReason = got.reason;
      }
      contention[blocked] += 1;
      if (now() >= deadline) {
        const holders = listSlots(dir).map(readSlot).filter(Boolean).map((s) => ({ pid: s.pid, project: s.project, startedAt: s.startedAt }));
        leave();
        return { ok: false, busy: true, waitedMs: timeoutMs, cap: limit, holders, contention, reason: lastReason, detail: `UVE slots busy (${limit} max): ${lastReason}; held by ${holders.map((h) => h.pid).join(', ') || 'unknown'}` };
      }
      await sleep(Math.min(pollMs, Math.max(1, deadline - now())));
    }
  } catch (e) { leave(); throw e; }

  function tryGrant() {
    const lease = (startedAt) => ({ ...base, startedAt, token });
    for (let i = 0; i < limit; i += 1) {
      const file = path.join(dir, `slot-${i}.slot`);
      let fd;
      try { fd = fs.openSync(file, 'wx'); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
      const startedAt = now();
      const rec = lease(new Date(startedAt).toISOString());
      try { fs.writeSync(fd, JSON.stringify({ ...rec, startedAtMs: startedAt })); } finally { fs.closeSync(fd); }
      const held = [];
      for (const name of exclusiveResources) {
        const rf = resFile(dir, name);
        try { fs.writeFileSync(rf, JSON.stringify({ ...rec, resource: name }), { flag: 'wx' }); held.push(rf); } catch (e) {
          if (e.code !== 'EEXIST') throw e;
          for (const h of held) fs.rmSync(h, { force: true });
          fs.rmSync(file, { force: true });
          return { ok: false, blocked: 'resource', reason: `exclusive resource busy: ${name}` };
        }
      }
      // granted: account boost, leave the queue
      const waiters = listBy(qdir, '.q').map(readSlot).filter(Boolean);
      const oldest = [...waiters].sort(byAge)[0];
      const prev = readJson(stateFile, {}).consecutiveBoosts || 0;
      try { fs.writeFileSync(stateFile, JSON.stringify({ consecutiveBoosts: oldest && oldest.ticket !== ticket ? prev + 1 : 0, lastProject: project })); } catch { /* best effort */ }
      leave();
      return { ok: true, handle: makeHandle(file, held, startedAt, i) };
    }
    return { ok: false, blocked: 'slots', reason: `all ${limit} slots held` };
  }

  function makeHandle(file, held, startedAt, slot) {
    let metrics = null;
    const handle = {
      ok: true, token, file, slot, ticket, exclusiveResources: held,
      release: () => {
        const execMs = now() - startedAt;
        metrics = { project, projectId, priority: prio, kind: k, memEstimateMb, queuedMs: startedAt - queuedAt, execMs, contentionEvents: { ...contention, total: Object.values(contention).reduce((a, b) => a + b, 0) } };
        for (const h of held) if (readSlot(h)?.token === token) fs.rmSync(h, { force: true });
        const ok = releaseSlot(file, token);
        try { fs.appendFileSync(path.join(dir, 'metrics.jsonl'), `${JSON.stringify(metrics)}\n`); } catch { /* best effort */ }
        return ok;
      },
      metrics: () => metrics,
    };
    if (installHandlers) installCleanup(handle);
    return handle;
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
