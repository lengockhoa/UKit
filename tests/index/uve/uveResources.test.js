import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  cgroupCpuQuota, cgroupMemMaxMb, countCpuList, physicalFromCpuinfo, readCores, budgetOf, machineProfile,
  decideSlots, acquireLease, liveLeases, leasesDir, profilePath, coordinatorEnabled, leaseWorkers, workerMbFromHistory,
} from '../../../template_project/.claude/ukit/index/uve-resources.mjs';

const fsReader = (files) => (f) => { if (f in files) return files[f]; throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };
const sysctl = (vals) => (cmd, args) => { if (cmd !== 'sysctl' || !(args[1] in vals)) throw new Error('no'); return `${vals[args[1]]}\n`; };
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;
const fakeProfile = (o = {}) => ({ budget: 4, logicalCores: 10, availableMemMb: 16000, ...o });

let home; let env;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-res-')); env = { HOME: home }; });
afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });
const lease = (o = {}) => acquireLease({ env, profile: fakeProfile(), loadavg: () => [0, 0, 0], installHandlers: false, ...o });

describe('profile parsing (injected fakes)', () => {
  it('cgroup v2 cpu.max quota and unlimited', () => {
    expect(cgroupCpuQuota(fsReader({ '/sys/fs/cgroup/cpu.max': '250000 100000\n' }))).toBe(2.5);
    expect(cgroupCpuQuota(fsReader({ '/sys/fs/cgroup/cpu.max': 'max 100000\n' }))).toBeNull();
  });
  it('cgroup v1 cfs quota/period and -1 unlimited', () => {
    expect(cgroupCpuQuota(fsReader({ '/sys/fs/cgroup/cpu/cpu.cfs_quota_us': '200000', '/sys/fs/cgroup/cpu/cpu.cfs_period_us': '100000' }))).toBe(2);
    expect(cgroupCpuQuota(fsReader({ '/sys/fs/cgroup/cpu/cpu.cfs_quota_us': '-1', '/sys/fs/cgroup/cpu/cpu.cfs_period_us': '100000' }))).toBeNull();
    expect(cgroupCpuQuota(fsReader({}))).toBeNull();
  });
  it('cgroup memory.max v2 / v1 sentinel / max', () => {
    expect(cgroupMemMaxMb(fsReader({ '/sys/fs/cgroup/memory.max': String(4 * 1024 ** 3) }))).toBe(4096);
    expect(cgroupMemMaxMb(fsReader({ '/sys/fs/cgroup/memory.max': 'max\n' }))).toBeNull();
    expect(cgroupMemMaxMb(fsReader({ '/sys/fs/cgroup/memory/memory.limit_in_bytes': '9223372036854771712' }))).toBeNull();
  });
  it('cpulist and cpuinfo physical core counting', () => {
    expect(countCpuList('0-7,16-23\n')).toBe(16);
    expect(countCpuList('3')).toBe(1);
    const info = ['physical id\t: 0', 'core id\t\t: 0', 'physical id\t: 0', 'core id\t\t: 0', 'physical id\t: 0', 'core id\t\t: 1', 'physical id\t: 1', 'core id\t\t: 0'].join('\n');
    expect(physicalFromCpuinfo(info)).toBe(3);
    expect(physicalFromCpuinfo('processor : 0')).toBeNull();
  });
  it('darwin: perf-level cores from sysctl; Intel Mac without perflevel', () => {
    const m4 = readCores({ platform: 'darwin', logical: 10, exec: sysctl({ 'hw.physicalcpu': 10, 'hw.perflevel0.physicalcpu': 4, 'hw.perflevel1.physicalcpu': 6 }) });
    expect(m4).toMatchObject({ physicalCores: 10, perfCores: 4, effCores: 6 });
    expect(budgetOf({ ...m4, availableParallelism: 10 })).toBe(4);
    const intel = readCores({ platform: 'darwin', logical: 8, exec: sysctl({ 'hw.physicalcpu': 4 }) });
    expect(intel.perfCores).toBeNull();
    expect(budgetOf({ ...intel, availableParallelism: 8 })).toBe(4);
  });
  it('linux container: cgroup quota caps the budget; hybrid Intel P-cores', () => {
    const files = { '/proc/cpuinfo': 'physical id : 0\ncore id : 0\nphysical id : 0\ncore id : 1\n', '/sys/fs/cgroup/cpu.max': '150000 100000', '/sys/fs/cgroup/memory.max': String(2 * 1024 ** 3) };
    const c = readCores({ platform: 'linux', logical: 64, readFile: fsReader(files), exec: () => { throw new Error('x'); } });
    expect(c).toMatchObject({ physicalCores: 2, cgroupCpuQuota: 1.5, cgroupMemMaxMb: 2048 });
    expect(budgetOf({ ...c, physicalCores: 32, availableParallelism: 64 })).toBe(1);
    const hybrid = readCores({ platform: 'linux', logical: 20, readFile: fsReader({ '/sys/devices/cpu_core/cpus': '0-11', '/sys/devices/cpu_atom/cpus': '12-19' }) });
    expect(hybrid).toMatchObject({ perfCores: 12, effCores: 8 });
  });
  it('win32: no probes, availableParallelism fallback', () => {
    const c = readCores({ platform: 'win32', logical: 12, readFile: () => { throw new Error('must not read'); }, exec: () => { throw new Error('must not exec'); } });
    expect(c).toMatchObject({ physicalCores: null, perfCores: null });
    expect(budgetOf({ ...c, availableParallelism: 6 })).toBe(6);
  });
});

describe('machineProfile cache', () => {
  const base = () => ({ env, platform: 'win32', host: 'h1', cpus: [{ model: 'M' }, { model: 'M' }], availableParallelism: 2, totalmem: 8 * 1024 ** 3, freemem: 3 * 1024 ** 3, version: '5.1.1' });
  it('writes under HOME/.ukit (never the project), reuses it, re-probes on key change', () => {
    const a = machineProfile(base());
    expect(a.source).toBe('probe');
    expect(profilePath(env)).toBe(path.join(home, '.ukit', 'machine-profile.json'));
    expect(JSON.parse(fs.readFileSync(profilePath(env), 'utf8')).key).toBe('h1|M|5.1.1');
    expect(machineProfile(base()).source).toBe('cache');
    expect(machineProfile({ ...base(), version: '5.2.0' }).source).toBe('probe');
    expect(machineProfile({ ...base(), host: 'h2' }).source).toBe('probe');
  });
  it('memory is live and capped by cgroup memory.max', () => {
    const p = machineProfile({ ...base(), platform: 'linux', cache: false, readFile: fsReader({ '/sys/fs/cgroup/memory.max': String(1024 ** 3) }) });
    expect(p).toMatchObject({ totalMemMb: 8192, memLimitMb: 1024, availableMemMb: 1024, budget: 2 });
  });
});

describe('decideSlots (pure)', () => {
  it('alone: request up to budget; never below 1', () => {
    expect(decideSlots({ requested: 8, budget: 4 }).slots).toBe(4);
    expect(decideSlots({ requested: 2, budget: 4 }).slots).toBe(2);
    expect(decideSlots({ requested: 0, budget: 4 }).slots).toBe(1);
  });
  it('shared: fair share and remaining capacity, min 1 when exhausted', () => {
    expect(decideSlots({ requested: 8, budget: 8, held: 2, holders: 1 }).slots).toBe(4);
    expect(decideSlots({ requested: 8, budget: 8, held: 7, holders: 1 }).slots).toBe(1);
    expect(decideSlots({ requested: 8, budget: 4, held: 4, holders: 3 }).slots).toBe(1);
  });
  it('overloaded host and low memory grant min', () => {
    expect(decideSlots({ requested: 8, budget: 8, load1: 31, logicalCores: 20 })).toMatchObject({ slots: 1 });
    expect(decideSlots({ requested: 8, budget: 8, availableMemMb: 1500, perWorkerMb: 512 }).slots).toBe(2);
    expect(decideSlots({ requested: 8, budget: 8, availableMemMb: 100, perWorkerMb: 512 }).slots).toBe(1);
  });
});

describe('global leases (tmp HOME)', () => {
  it('acquire writes a lease record under HOME/.ukit/leases; release removes it once', () => {
    const l = lease({ requested: 3, project: '/p' });
    expect(l.slots).toBe(3);
    expect(leasesDir(env)).toBe(path.join(home, '.ukit', 'leases'));
    const rec = JSON.parse(fs.readFileSync(l.file, 'utf8'));
    expect(rec).toMatchObject({ pid: process.pid, host: os.hostname(), slots: 3, project: '/p' });
    expect(rec).toHaveProperty('startToken');
    expect(fs.existsSync(path.join(leasesDir(env), '.lock'))).toBe(false);
    expect(l.release()).toBe(true);
    expect(l.release()).toBe(false);
    expect(fs.existsSync(l.file)).toBe(false);
  });
  it('concurrent holders share the budget; total stays bounded and nobody starves', () => {
    const a = lease(); const b = lease(); const c = lease();
    expect(a.slots).toBe(4);
    expect([b.slots, c.slots]).toEqual([1, 1]);
    a.release();
    const d = lease();
    expect(d.slots).toBe(1); // fair share floor(4/3) with b and c still holding
    [b, c, d].forEach((x) => x.release());
    expect(lease().slots).toBe(4);
  });
  it('reclaims a lease whose owner pid is dead on this host', () => {
    const dir = leasesDir(env); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'lease-dead.json'), JSON.stringify({ pid: deadPid(), host: os.hostname(), startToken: 'x', token: 'x', slots: 4 }));
    expect(lease().slots).toBe(4);
    expect(fs.existsSync(path.join(dir, 'lease-dead.json'))).toBe(false);
  });
  it('reclaims a live pid with a mismatching start token (pid reuse) when the token is observable', () => {
    const dir = leasesDir(env); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'lease-reuse.json');
    fs.writeFileSync(f, JSON.stringify({ pid: process.pid, host: os.hostname(), startToken: 'not-me', token: 'not-me', slots: 4 }));
    const l = lease();
    if (process.platform === 'win32') expect(l.slots).toBe(1); // start token unobservable: kept (conservative)
    else { expect(l.slots).toBe(4); expect(fs.existsSync(f)).toBe(false); }
  });
  it('keeps live leases and ignores other hosts (shared HOME)', () => {
    const dir = leasesDir(env); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'lease-other.json'), JSON.stringify({ pid: 1, host: 'elsewhere', slots: 4 }));
    const a = lease();
    expect(a.slots).toBe(4);
    expect(liveLeases(dir).map((l) => l.pid)).toEqual([process.pid]);
    expect(fs.existsSync(path.join(dir, 'lease-other.json'))).toBe(true);
  });
  it('reclaims a stale lock left by a dead process', () => {
    const dir = leasesDir(env); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.lock'), JSON.stringify({ pid: deadPid(), host: os.hostname(), token: 'x', at: 0 }));
    expect(lease().slots).toBe(4);
  });
  it('overloaded host grants the minimum; UKIT_UVE_RESOURCE_SLOTS overrides the budget', () => {
    const hot = lease({ loadavg: () => [40, 0, 0] });
    expect(hot.slots).toBe(1); hot.release();
    const l = lease({ env: { ...env, UKIT_UVE_RESOURCE_SLOTS: '2' } });
    expect(l).toMatchObject({ slots: 2, budget: 2 });
  });
  it('exit handler is removed on release (no listener leak)', () => {
    const before = process.listenerCount('exit');
    const l = lease({ installHandlers: true });
    expect(process.listenerCount('exit')).toBe(before + 1);
    l.release();
    expect(process.listenerCount('exit')).toBe(before);
  });
});

describe('test-batches wiring', () => {
  const ctxOf = (workers = 1) => ({ root: home, storage: path.join(home, 'st'), workers });
  const writeCfg = (v) => { fs.mkdirSync(path.join(home, '.ukit', 'storage'), { recursive: true }); fs.writeFileSync(path.join(home, '.ukit', 'storage', 'config.json'), JSON.stringify(v)); };
  it('off by default; on via config (bool or {enabled}); env overrides', () => {
    expect(coordinatorEnabled(home, {})).toBe(false);
    expect(leaseWorkers(ctxOf(), { env })).toBeNull();
    writeCfg({ uve: { resourceCoordinator: true } });
    expect(coordinatorEnabled(home, {})).toBe(true);
    expect(coordinatorEnabled(home, { UKIT_UVE_RESOURCE_COORDINATOR: '0' })).toBe(false);
    writeCfg({ uve: { resourceCoordinator: { enabled: true } } });
    expect(coordinatorEnabled(home, {})).toBe(true);
  });
  it('lease honours an explicit worker request; unset asks for the budget', () => {
    writeCfg({ uve: { resourceCoordinator: true } });
    const a = leaseWorkers(ctxOf(2), { env, profile: fakeProfile(), loadavg: () => [0, 0, 0], installHandlers: false });
    expect(a.slots).toBe(2); a.release();
    const b = leaseWorkers(ctxOf(1), { env, profile: fakeProfile(), loadavg: () => [0, 0, 0], installHandlers: false });
    expect(b.slots).toBe(4); b.release();
  });
  it('runSuite takes the lease and releases it even when the inner run throws', async () => {
    const { runSuite } = await import('../../../template_project/.claude/ukit/index/test-batches.mjs');
    let released = 0; let seen = null;
    const leaseWorkersFake = (c) => { seen = c; return { slots: 2, budget: 4, holders: 0, reason: 'alone', release: () => { released += 1; } }; };
    const ctx = { root: home, runId: 'r', runDir: home, storage: home, guard: [], batchFiles: 1, workers: 1, config: {} };
    await runSuite(ctx, 'nope', { slots: false, leaseWorkers: leaseWorkersFake }).catch(() => {});
    expect(seen).toBe(ctx);
    expect(released).toBe(1);
  });
  it('per-worker memory from measured high-water history', () => {
    expect(workerMbFromHistory(path.join(home, 'none'))).toBe(512);
    fs.mkdirSync(path.join(home, 'st'), { recursive: true });
    fs.writeFileSync(path.join(home, 'st', 'history.json'), JSON.stringify({ files: { a: { isolatedPeakMb: 300 }, b: { ms: 5 }, c: { isolatedPeakMb: 1000 } } }));
    expect(workerMbFromHistory(path.join(home, 'st'))).toBe(1200);
  });
});
