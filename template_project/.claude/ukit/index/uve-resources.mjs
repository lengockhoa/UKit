// UVE machine-aware, cross-process admission for test WORKERS (UVE §32, req 681-710).
// uve-slots.mjs admits whole runs (one slot per run); this module sizes how many in-run workers a run may use so that
// several concurrent UKit runs on one machine (agents, worktrees, release verify) share one worker budget instead of
// each spawning a full pool. Plain node ESM, no daemon, no timers; cooperative (only callers are limited).
//
//   machineProfile()  logical/physical/perf cores, cgroup cpu quota + memory.max, available memory; static part cached
//                     per user at ~/.ukit/machine-profile.json keyed by host + cpu model + version (never in the project).
//   acquireLease()    global per-user lease dir ~/.ukit/leases/: lease-*.json {pid, host, startToken, slots, project, at}
//                     written under a short O_EXCL lock; stale leases (owner pid dead on this host, or start-token
//                     mismatch = pid reuse) are reclaimed with lockOwnerProvablyDead from lib/impact.mjs.
//   leaseWorkers()    test-batches wiring; null unless `.ukit/storage/config.json` uve.resourceCoordinator is on.
// Linux cgroup and Windows paths are exercised with injected readers only (execution unverified on those OSes).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { processStartToken, lockOwnerProvablyDead } from './lib/impact.mjs';
import { HISTORY_SCHEMA } from './test-batches.mjs';

export const PROFILE_SCHEMA = 1;
export const DEFAULT_WORKER_MB = 512;
export const DEFAULT_WORKER_DISK_MB = 256; // scratch space one test worker may write (tmp projects, caches)
const LOCK_STALE_MS = 10_000;

export function homeOf(env = process.env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}
export const profilePath = (env = process.env) => path.join(homeOf(env), '.ukit', 'machine-profile.json');
export const leasesDir = (env = process.env) => env.UKIT_UVE_LEASES_DIR || path.join(homeOf(env), '.ukit', 'leases');

const intOf = (s) => { const t = String(s ?? '').trim(); return /^\d+$/.test(t) ? Number(t) : null; };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const defaultExec = (c, a) => execFileSync(c, a, { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });

// ---------------------------------------------------------------- parsers (pure)

/** cgroup cpu quota in cores (fractional) or null = unlimited/unknown. v2 `cpu.max`, then v1 cfs quota/period. */
export function cgroupCpuQuota(readFile) {
  const tryRead = (f) => { try { return readFile(f); } catch { return null; } };
  const v2 = tryRead('/sys/fs/cgroup/cpu.max');
  if (v2 != null) {
    const [q, p] = String(v2).trim().split(/\s+/);
    const quota = intOf(q); const period = intOf(p) || 100000;
    return quota != null && quota > 0 ? quota / period : null; // "max" => unlimited
  }
  const q = Number(String(tryRead('/sys/fs/cgroup/cpu/cpu.cfs_quota_us') ?? '').trim());
  const p = Number(String(tryRead('/sys/fs/cgroup/cpu/cpu.cfs_period_us') ?? '').trim());
  return Number.isFinite(q) && q > 0 && Number.isFinite(p) && p > 0 ? q / p : null; // -1 => unlimited
}

/** cgroup memory limit in MB or null (v2 `memory.max`, v1 limit_in_bytes; "max" and the v1 sentinel mean none). */
export function cgroupMemMaxMb(readFile) {
  for (const f of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    let raw; try { raw = readFile(f); } catch { continue; }
    const n = intOf(raw);
    if (n != null && n > 0 && n < 2 ** 60) return Math.floor(n / 1048576);
    if (n == null && String(raw).trim() === 'max') return null;
  }
  return null;
}

/** Count of CPUs in a Linux cpulist string like "0-7,16-23". */
export function countCpuList(text) {
  let n = 0;
  for (const part of String(text ?? '').trim().split(',').filter(Boolean)) {
    const [a, b] = part.split('-').map(Number);
    if (Number.isInteger(a)) n += Number.isInteger(b) && b >= a ? b - a + 1 : 1;
  }
  return n || null;
}

/** Physical cores from /proc/cpuinfo (distinct physical id + core id); null when the fields are absent. */
export function physicalFromCpuinfo(text) {
  const seen = new Set(); let phys = '0';
  for (const line of String(text ?? '').split('\n')) {
    const m = /^(physical id|core id)\s*:\s*(\d+)/.exec(line);
    if (!m) continue;
    if (m[1] === 'physical id') phys = m[2]; else seen.add(`${phys}:${m[2]}`);
  }
  return seen.size || null;
}

/** Core counts per platform; every reader injectable. */
export function readCores({ platform = process.platform, readFile = (f) => fs.readFileSync(f, 'utf8'), exec = defaultExec, logical = os.cpus().length } = {}) {
  const out = { logicalCores: logical, physicalCores: null, perfCores: null, effCores: null, cgroupCpuQuota: null, cgroupMemMaxMb: null };
  if (platform === 'darwin') {
    const sys = (k) => { try { return intOf(exec('sysctl', ['-n', k])); } catch { return null; } };
    out.physicalCores = sys('hw.physicalcpu');
    out.perfCores = sys('hw.perflevel0.physicalcpu'); // Apple silicon P-cores; absent on Intel Macs
    out.effCores = out.perfCores != null ? sys('hw.perflevel1.physicalcpu') : null;
  } else if (platform === 'linux') {
    try { out.physicalCores = physicalFromCpuinfo(readFile('/proc/cpuinfo')); } catch { /* none */ }
    try { out.perfCores = countCpuList(readFile('/sys/devices/cpu_core/cpus')); } catch { /* not hybrid Intel */ }
    try { out.effCores = out.perfCores ? countCpuList(readFile('/sys/devices/cpu_atom/cpus')) : null; } catch { /* none */ }
    out.cgroupCpuQuota = cgroupCpuQuota(readFile);
    out.cgroupMemMaxMb = cgroupMemMaxMb(readFile);
  }
  return out;
}

/** Worker budget: perf cores (else physical, else logical), capped by cgroup quota and by availableParallelism. */
export function budgetOf(p) {
  let b = p.perfCores || p.physicalCores || p.logicalCores || 1;
  if (p.cgroupCpuQuota) b = Math.min(b, Math.max(1, Math.floor(p.cgroupCpuQuota)));
  if (p.availableParallelism) b = Math.min(b, p.availableParallelism);
  return Math.max(1, b);
}

// ---------------------------------------------------------------- profile (cached per user)

/** Free MB on the volume that holds the OS temp dir (where test workers write); null when unreadable (= do not limit). */
export function tmpFreeDiskMb(dir = os.tmpdir(), statfs = fs.statfsSync) {
  try { const s = statfs(dir); return Math.floor((Number(s.bavail) * Number(s.bsize)) / 1048576); } catch { return null; }
}

/** Percent of the last 10 s in which some task waited for I/O (Linux pressure stall information); null where the system does not say. */
export function ioStalledPct({ platform = process.platform, readFile = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  if (platform !== 'linux') return null;
  try { const v = Number(/^some\b.*\bavg10=([\d.]+)/m.exec(readFile('/proc/pressure/io'))?.[1] ?? NaN); return Number.isFinite(v) ? v : null; } catch { return null; }
}
export const IO_STALLED_LIMIT_PCT = 50; // waiting half of the time: more readers and writers only lengthen the queue

/**
 * Machine profile. Static fields (cores, quotas) are cached in ~/.ukit/machine-profile.json under the key
 * host|cpuModel|version; memory and load are always read live. All OS access is injectable for tests.
 */
export function machineProfile({
  env = process.env, platform = process.platform, readFile, exec, host = os.hostname(),
  cpus = os.cpus(), availableParallelism = typeof os.availableParallelism === 'function' ? os.availableParallelism() : cpus.length,
  totalmem = os.totalmem(), freemem = os.freemem(), freeDiskMb = tmpFreeDiskMb(), version = env.UKIT_VERSION || `schema-${PROFILE_SCHEMA}`, cache = true,
} = {}) {
  const cpuModel = String(cpus[0]?.model ?? 'unknown').trim();
  const key = `${host}|${cpuModel}|${version}`;
  const file = profilePath(env);
  let stat = null; let source = 'probe';
  const cached = cache ? readJson(file) : null;
  if (cached?.key === key && cached.schema === PROFILE_SCHEMA && cached.static) { stat = cached.static; source = 'cache'; }
  if (!stat) {
    stat = { ...readCores({ platform, readFile, exec, logical: cpus.length }), availableParallelism, platform };
    if (cache) {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, `${JSON.stringify({ schema: PROFILE_SCHEMA, key, at: new Date().toISOString(), static: stat })}\n`);
        fs.renameSync(tmp, file);
      } catch { /* best effort: an unwritable HOME only loses the cache */ }
    }
  }
  const totalMemMb = Math.floor(totalmem / 1048576);
  const memLimit = stat.cgroupMemMaxMb ? Math.min(stat.cgroupMemMaxMb, totalMemMb) : totalMemMb;
  const availableMemMb = Math.min(Math.floor(freemem / 1048576), memLimit);
  return { key, host, cpuModel, ...stat, totalMemMb, memLimitMb: memLimit, availableMemMb, availableDiskMb: freeDiskMb, ioStalledPct: ioStalledPct({ platform, readFile }), budget: budgetOf(stat), source };
}

// ---------------------------------------------------------------- leases

const OWN = { token: undefined };
const ownToken = () => (OWN.token === undefined ? (OWN.token = processStartToken(process.pid)) : OWN.token);

/** Short critical section around read-decide-write; a dead or ancient lock holder is reclaimed. */
function withLock(dir, fn) {
  const lp = path.join(dir, '.lock');
  const body = JSON.stringify({ pid: process.pid, host: os.hostname(), token: ownToken(), at: Date.now() });
  for (let i = 0; i < 200; i += 1) {
    let fd;
    try { fd = fs.openSync(lp, 'wx'); } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let age = 0; try { age = Date.now() - fs.statSync(lp).mtimeMs; } catch { continue; }
      if (age > LOCK_STALE_MS || lockOwnerProvablyDead(lp)) { try { fs.unlinkSync(lp); } catch { /* raced */ } continue; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      continue;
    }
    try { fs.writeSync(fd, body); } finally { fs.closeSync(fd); }
    try { return fn(); } finally { try { fs.unlinkSync(lp); } catch { /* gone */ } }
  }
  return fn(); // lock unobtainable for ~2 s: decide without it (still bounded by fair share), never block the run
}

/** Live leases on this host; stale ones (owner provably dead or start token mismatch) are removed. */
export function liveLeases(dir, { host = os.hostname(), reclaim = true } = {}) {
  let names = []; try { names = fs.readdirSync(dir).filter((n) => n.startsWith('lease-') && n.endsWith('.json')); } catch { return []; }
  const out = [];
  for (const n of names) {
    const file = path.join(dir, n);
    const rec = readJson(file);
    if (!rec || rec.host !== host) continue; // shared HOME across hosts: other machines have their own budget
    if (reclaim && lockOwnerProvablyDead(file)) { try { fs.unlinkSync(file); } catch { /* raced */ } continue; }
    out.push({ ...rec, file });
  }
  return out;
}

/**
 * Pure grant decision. At least `min` (>=1) always (no starvation); alone: up to the budget; with other holders: at most
 * the fair share floor(budget / (holders + 1)) and at most what is free; overloaded host or low memory: min.
 */
export function decideSlots({ requested, budget, held = 0, holders = 0, min = 1, load1 = 0, logicalCores = 1, availableMemMb = Infinity, perWorkerMb = DEFAULT_WORKER_MB, availableDiskMb = Infinity, perWorkerDiskMb = DEFAULT_WORKER_DISK_MB, ioStalled = 0 }) {
  const floor = Math.max(1, min);
  const want = Math.max(floor, Math.floor(requested) || floor);
  if (load1 > logicalCores * 1.5) return { slots: floor, reason: `load ${load1.toFixed(1)} > ${logicalCores}x1.5` };
  let slots = Math.min(want, budget); let reason = holders ? 'shared' : 'alone';
  if (holders) {
    const fair = Math.max(1, Math.floor(budget / (holders + 1)));
    slots = Math.min(slots, fair, Math.max(0, budget - held));
    reason = `fair share ${fair} of ${budget}, ${held} held by ${holders}`;
  }
  const byMem = Math.floor(availableMemMb / Math.max(1, perWorkerMb));
  if (Number.isFinite(byMem) && byMem < slots) { slots = byMem; reason = `memory ${availableMemMb} MB / ${perWorkerMb} MB per worker`; }
  const byDisk = Math.floor(availableDiskMb / Math.max(1, perWorkerDiskMb));
  if (Number.isFinite(byDisk) && byDisk < slots) { slots = byDisk; reason = `disk ${availableDiskMb} MB / ${perWorkerDiskMb} MB per worker`; }
  if (ioStalled >= IO_STALLED_LIMIT_PCT && slots > 1) { slots = Math.floor(slots / 2); reason = `I/O stalled ${ioStalled} % of the last 10 s`; }
  return { slots: Math.max(floor, slots), reason };
}

/**
 * Take a worker lease. Returns { slots, budget, held, holders, reason, file, release() }. Never waits for capacity: the
 * caller always gets >= min immediately. Injectable: env (HOME), profile, loadavg, host, pid, token.
 */
export function acquireLease({
  requested, min = 1, project = process.cwd(), perWorkerMb = DEFAULT_WORKER_MB, env = process.env, profile = null,
  loadavg = os.loadavg, host = os.hostname(), pid = process.pid, token = pid === process.pid ? ownToken() : null,
  installHandlers = true,
} = {}) {
  const prof = profile ?? machineProfile({ env });
  const budget = Number(env.UKIT_UVE_RESOURCE_SLOTS) >= 1 ? Math.floor(Number(env.UKIT_UVE_RESOURCE_SLOTS)) : prof.budget;
  const dir = leasesDir(env);
  fs.mkdirSync(dir, { recursive: true });
  const id = crypto.randomBytes(6).toString('hex');
  const file = path.join(dir, `lease-${pid}-${id}.json`);
  const decision = withLock(dir, () => {
    const others = liveLeases(dir, { host });
    const held = others.reduce((a, l) => a + (Number(l.slots) || 0), 0);
    const d = decideSlots({ requested: requested ?? budget, budget, held, holders: others.length, min, load1: loadavg()[0], logicalCores: prof.logicalCores, availableMemMb: prof.availableMemMb, perWorkerMb, availableDiskMb: prof.availableDiskMb ?? Infinity, ioStalled: prof.ioStalledPct ?? 0 });
    // `token` duplicates startToken because lockOwnerProvablyDead (shared with impact.mjs) reads that field name.
    const rec = { pid, host, startToken: token, token, slots: d.slots, project, at: new Date().toISOString() };
    const fd = fs.openSync(file, 'wx');
    try { fs.writeSync(fd, JSON.stringify(rec)); } finally { fs.closeSync(fd); }
    return { ...d, held, holders: others.length };
  });
  let released = false;
  const lease = {
    ...decision, budget, file,
    release() {
      if (released) return false;
      released = true;
      if (onExit) process.removeListener('exit', onExit);
      const rec = readJson(file);
      if (!rec || rec.pid !== pid) return false;
      try { fs.unlinkSync(file); return true; } catch { return false; }
    },
  };
  const onExit = installHandlers ? () => lease.release() : null;
  if (onExit) process.once('exit', onExit);
  return lease;
}

// ---------------------------------------------------------------- test-batches wiring

/** True when `.ukit/storage/config.json` uve.resourceCoordinator is on (true or {enabled:true}); env 1/0 overrides. */
export function coordinatorEnabled(root, env = process.env) {
  if (env.UKIT_UVE_RESOURCE_COORDINATOR === '1') return true;
  if (env.UKIT_UVE_RESOURCE_COORDINATOR === '0') return false;
  const v = readJson(path.join(root, '.ukit', 'storage', 'config.json'))?.uve?.resourceCoordinator;
  return v === true || v?.enabled === true;
}

/** Highest measured per-file high-water (isolatedPeakMb) from test-batches history, +20 %; default when unmeasured. */
export function workerMbFromHistory(storage) {
  const hist = readJson(path.join(storage, 'history.json'));
  const files = (hist && (hist.schema === undefined || hist.schema === HISTORY_SCHEMA) ? hist.files : null) ?? {}; // unknown schema: cold (default)
  const peaks = Object.values(files).map((f) => Number(f?.isolatedPeakMb)).filter((n) => Number.isFinite(n) && n > 0);
  return peaks.length ? Math.ceil(Math.max(...peaks) * 1.2) : DEFAULT_WORKER_MB;
}

/**
 * Worker lease for a test-batches run context, or null when the coordinator is off. An explicit workers > 1 is the
 * request; the default (1) means "unset" and asks for the machine budget.
 */
export function leaseWorkers(ctx, { env = process.env, ...rest } = {}) {
  if (!coordinatorEnabled(ctx.root, env)) return null;
  try {
    return acquireLease({ requested: ctx.workers > 1 ? ctx.workers : undefined, project: ctx.root, perWorkerMb: workerMbFromHistory(ctx.storage), env, ...rest });
  } catch { return null; } // coordination is an optimisation: never fail the run because of it
}
