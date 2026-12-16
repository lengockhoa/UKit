// @test-size medium
// UVE batch 9 resource scheduling + worker hygiene.
// Plan: integration, 17 cases. Real tmp slot dir (UKIT_UVE_SLOTS_DIR via env arg, removed in afterEach), localhost
// servers closed after use; injected clock/memory for slots. No child process spawn except
// one throwaway `node -e ''` to obtain a dead pid.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { runWithReuseGate } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { spawnSync } from 'node:child_process';
import {
  checkAction, shouldRecycle, killProcessTree, DEFAULT_RECYCLE,
} from '../../../template_project/.claude/ukit/index/uve-worker-hygiene.mjs';
import {
  acquireSlot, pickNext, readMemory, memoryAdmits, recordRss, predictMemMb, reclaimStale, maxSlots, ownerGone, DEFAULT_MEM_ESTIMATE_MB, slotsDir,
} from '../../../template_project/.claude/ukit/index/uve-slots.mjs';

let home; let env;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'w182-')); env = { UKIT_UVE_SLOTS_DIR: path.join(home, 'slots') }; });
afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });

const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;
const kinds = (v) => v.findings.map((f) => f.kind);
// Deterministic clock: sleep advances it, so a deadline is reached without waiting.
const clock = () => { let t = 1_000_000; return { now: () => t, sleep: async (ms) => { t += ms; } }; };
const quiet = { memory: () => ({ availableMb: 64_000, source: 'test', pressure: 'normal' }), installHandlers: false, pollMs: 10, timeoutMs: 100 };

describe('worker hygiene: leak detection between actions', () => {
  it('a clean action is clean; leaked global, env var and process listener are each reported (and only growth counts)', async () => {
    expect((await checkAction(() => { /* no side effects */ })).clean).toBe(true);
    const onceListener = () => {};
    const prior = process.env.W182_LEAK;
    let verdict;
    try {
      delete process.env.W182_LEAK;
      verdict = await checkAction(() => {
        globalThis.__w182_leak = 1;
        process.env.W182_LEAK = '1';
        process.on('SIGUSR2', onceListener);
      });
    } finally {
      delete globalThis.__w182_leak;
      if (prior === undefined) delete process.env.W182_LEAK;
      else process.env.W182_LEAK = prior;
      process.removeListener('SIGUSR2', onceListener);
    }
    expect(verdict.clean).toBe(false);
    expect(kinds(verdict)).toEqual(expect.arrayContaining(['globals', 'env', 'process-listeners']));
    expect(verdict.findings.find((f) => f.kind === 'globals').detail).toContain('__w182_leak');
    expect(verdict.findings.find((f) => f.kind === 'env').detail).toContain('W182_LEAK');
  });

  it.skipIf(typeof process.getActiveResourcesInfo !== 'function')('an unreleased timer is reported as an active resource; clearing it inside the action is clean', async () => {
    let t;
    let leaky;
    try { leaky = await checkAction(() => { t = setTimeout(() => {}, 60_000); }); }
    finally { clearTimeout(t); }
    expect(kinds(leaky)).toContain('active-resources');
    const tidy = await checkAction(() => { const x = setTimeout(() => {}, 60_000); clearTimeout(x); });
    expect(tidy.clean).toBe(true);
  });

  it.skipIf(typeof process._getActiveHandles !== 'function')('an open socket server (handle) is reported; closing it inside the action is clean', async () => {
    let srv;
    const leaky = await checkAction(async () => { srv = net.createServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); });
    try {
      expect(kinds(leaky)).toEqual(expect.arrayContaining(['active-handles']));
      expect(JSON.stringify(leaky.findings)).toContain('Server');
    } finally { await new Promise((r) => srv.close(r)); }
    const tidy = await checkAction(async () => {
      const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); await new Promise((r) => s.close(r));
    }, { settleMs: 20 });
    expect(tidy.clean).toBe(true);
  });

  it('a throwing action is captured as error and still gets the leak verdict', async () => {
    const v = await checkAction(() => { globalThis.__w182_t = 1; throw new Error('boom'); });
    delete globalThis.__w182_t;
    expect(v.error.message).toBe('boom');
    expect(kinds(v)).toContain('globals');
  });
});

describe('worker recycling and process-tree termination', () => {
  it('recycles only between actions: busy vetoes everything; dirty, action count and RSS each retire the worker', () => {
    expect(shouldRecycle({ busy: true, dirty: true, actions: 9999, rssMb: 99999 })).toMatchObject({ recycle: false });
    expect(shouldRecycle({ busy: false, dirty: true, actions: 0 }).recycle).toBe(true);
    expect(shouldRecycle({ busy: false, actions: DEFAULT_RECYCLE.maxActions }).reason).toMatch(/actions/);
    expect(shouldRecycle({ busy: false, actions: 1, rssMb: DEFAULT_RECYCLE.maxRssMb }).reason).toMatch(/rss/);
    expect(shouldRecycle({ busy: false, actions: 1, rssMb: 10 })).toMatchObject({ recycle: false, reason: 'within limits' });
    expect(shouldRecycle({ busy: false, actions: 3, rssMb: 10 }, { maxActions: 3, maxRssMb: 5000 }).recycle).toBe(true);
  });

  it.each([['actions', DEFAULT_RECYCLE.maxActions], ['rssMb', DEFAULT_RECYCLE.maxRssMb]])(
    'reuse gate selects a fresh batch at the %s threshold but not just below it', async (field, limit) => {
      const calls = [];
      const runBatch = async (ctx) => {
        calls.push(ctx.reuse === true);
        return { complete: true, fileErrors: [], silentFiles: [], results: [{ outcome: 'passed' }], peakRss: null };
      };
      for (const value of [limit - 1, limit]) {
        const worker = { actions: 0, rssMb: 0, dirty: false, reusedBatches: 0, fallbacks: [], [field]: value };
        await runWithReuseGate({ persistentWorkers: true }, { name: 'vitest', reuseArgs: ['x'] },
          { index: 1, files: ['f'], reuse: true }, worker, { runBatch });
      }
      expect(calls).toEqual([true, false]);
    });

  it('killProcessTree uses the platform mechanism: process group on POSIX, taskkill /T /F on Windows; bad pid refused', () => {
    const sent = [];
    const posix = killProcessTree(4242, { platform: 'linux', kill: (p, s) => sent.push([p, s]) });
    expect(posix).toMatchObject({ ok: true, how: 'process-group' });
    expect(sent).toEqual([[-4242, 'SIGKILL']]);
    const ran = [];
    const win = killProcessTree(4242, { platform: 'win32', run: (c, a) => { ran.push([c, ...a]); return { status: 0 }; } });
    expect(win).toMatchObject({ ok: true, how: 'taskkill' });
    expect(ran).toEqual([['taskkill', '/pid', '4242', '/T', '/F']]);
    expect(killProcessTree(0).ok).toBe(false);
    const gone = killProcessTree(4242, { platform: 'linux', kill: () => { throw Object.assign(new Error('x'), { code: 'ESRCH' }); } });
    expect(gone).toMatchObject({ ok: false, error: 'ESRCH' });
  });
});

describe('resource scheduler: bounded slots, exclusive locks, fairness', () => {
  it('concurrency is bounded by the cap: the extra caller gets busy with the holder named, and gets in once the slot is released', async () => {
    const a = await acquireSlot({ ...quiet, env, cap: 1, ...clock(), pid: process.pid });
    expect(a.ok).toBe(true);
    const blocked = await acquireSlot({ ...quiet, env, cap: 1, ...clock() });
    expect(blocked).toMatchObject({ ok: false, busy: true, cap: 1 });
    expect(blocked.holders.map((h) => h.pid)).toEqual([process.pid]);
    expect(blocked.contention.slots).toBeGreaterThan(0);
    expect(fs.readdirSync(path.join(slotsDir(env), 'queue'))).toEqual([]); // timed-out waiter leaves no ticket
    expect(a.release()).toBe(true);
    const b = await acquireSlot({ ...quiet, env, cap: 1, ...clock() });
    expect(b.ok).toBe(true);
    b.release();
  });

  it('an exclusive resource (fixed port / shared db) serialises holders even when slots are free, and is freed on release', async () => {
    const a = await acquireSlot({ ...quiet, env, cap: 3, ...clock(), exclusiveResources: ['db:5432'] });
    const other = await acquireSlot({ ...quiet, env, cap: 3, ...clock(), exclusiveResources: ['db:5432'] });
    expect(other).toMatchObject({ ok: false, busy: true });
    expect(other.contention.resource).toBeGreaterThan(0);
    expect(other.reason).toMatch(/exclusive resource busy: db:5432/);
    const unrelated = await acquireSlot({ ...quiet, env, cap: 3, ...clock(), exclusiveResources: ['port:8080'] });
    expect(unrelated.ok).toBe(true); // different resource is not blocked
    a.release(); unrelated.release();
    const again = await acquireSlot({ ...quiet, env, cap: 3, ...clock(), exclusiveResources: ['db:5432'] });
    expect(again.ok).toBe(true);
    again.release();
  });

  it('priority boost is bounded: urgent/release jump the queue, FIFO within a priority, and after maxBoosts the oldest waiter wins', () => {
    const q = [
      { ticket: 'n1', queuedAt: 1, priority: 'normal' },
      { ticket: 'n2', queuedAt: 2, priority: 'normal' },
      { ticket: 'r1', queuedAt: 3, priority: 'release' },
      { ticket: 'u1', queuedAt: 4, priority: 'urgent' },
    ];
    expect(pickNext(q).ticket).toBe('u1');
    expect(pickNext(q.slice(0, 3)).ticket).toBe('r1');
    expect(pickNext(q.slice(0, 2)).ticket).toBe('n1');
    expect(pickNext(q, { maxBoosts: 3, consecutiveBoosts: 3 }).ticket).toBe('n1'); // starvation guard
    expect(pickNext(q, { maxBoosts: 3, consecutiveBoosts: 2 }).ticket).toBe('u1');
    expect(pickNext([])).toBeNull();
  });

  it('a stream of urgent work cannot starve a normal waiter indefinitely', () => {
    const normal = { ticket: 'n', queuedAt: 1, priority: 'normal' };
    let consecutive = 0; const order = [];
    for (let i = 0; i < 10; i += 1) {
      const urgent = { ticket: `u${i}`, queuedAt: 2 + i, priority: 'urgent' };
      const pick = pickNext([normal, urgent], { maxBoosts: 3, consecutiveBoosts: consecutive });
      order.push(pick.ticket);
      if (pick === normal) break;
      consecutive += 1;
    }
    expect(order).toEqual(['u0', 'u1', 'u2', 'n']);
  });

  it('stale slots are reclaimed only with ownership evidence: dead pid on this host yes; other host or live matching process no', async () => {
    const dir = slotsDir(env); fs.mkdirSync(dir, { recursive: true });
    const host = os.hostname();
    fs.writeFileSync(path.join(dir, 'slot-0.slot'), JSON.stringify({ pid: deadPid(), host, token: 't0' }));
    fs.writeFileSync(path.join(dir, 'slot-1.slot'), JSON.stringify({ pid: deadPid(), host: 'another-host', token: 't1' }));
    fs.writeFileSync(path.join(dir, 'slot-2.slot'), JSON.stringify({ pid: process.pid, host, procStart: 'S', token: 't2' }));
    fs.writeFileSync(path.join(dir, 'slot-3.slot'), JSON.stringify({ pid: process.pid, host, procStart: 'OLD', token: 't3' }));
    const n = reclaimStale(dir, host, () => 'S'); // startOf: our process "started" at S
    expect(n).toBe(2);
    expect(fs.readdirSync(dir).sort()).toEqual(['slot-1.slot', 'slot-2.slot']);
    expect(ownerGone({ pid: process.pid, host, procStart: 'S' }, { host, startOf: () => null })).toBe(false); // unobservable start: keep
  });
});

describe('memory pressure, cgroup limits and RSS telemetry', () => {
  it('macOS free memory comes from vm_stat and pressure from the OS level; critical pressure refuses admission', () => {
    const vm = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 1000.\nPages inactive: 2000.\nPages speculative: 500.\nPages purgeable: 500.\n';
    const mk = (level) => readMemory({ platform: 'darwin', freemem: () => 0, exec: (c) => (c === 'vm_stat' ? vm : `${level}\n`) });
    expect(mk(80)).toEqual({ availableMb: 63, source: 'vm_stat', pressure: 'normal' });
    expect(mk(20).pressure).toBe('warn');
    const crit = mk(5);
    expect(crit.pressure).toBe('critical');
    expect(memoryAdmits(crit, 1)).toMatchObject({ ok: false });
    expect(memoryAdmits({ availableMb: 5000, source: 't', pressure: 'warn' }, 4000)).toMatchObject({ ok: false }); // warn doubles the reserve
    expect(memoryAdmits({ availableMb: 5000, source: 't', pressure: 'normal' }, 4000)).toEqual({ ok: true });
  });

  it('a Linux cgroup limit caps available memory below host free memory; an admission under memory shortage is refused, never killed', () => {
    const files = { '/sys/fs/cgroup/memory.max': String(2048 * 1048576), '/sys/fs/cgroup/memory.current': String(1024 * 1048576) };
    const m = readMemory({ platform: 'linux', freemem: () => 64 * 1024 * 1048576, readFile: (f) => { if (f in files) return files[f]; throw new Error('ENOENT'); } });
    expect(m).toEqual({ availableMb: 1024, source: 'cgroup-v2', pressure: 'normal' });
    expect(memoryAdmits(m, 2048)).toMatchObject({ ok: false });
    const host = readMemory({ platform: 'linux', freemem: () => 512 * 1048576, readFile: (f) => { if (f in files) return files[f]; throw new Error('ENOENT'); } });
    expect(host.availableMb).toBe(512); // host free memory lower than the cgroup headroom wins
  });

  it('slot cap derives from a CPU share and measured memory, not all logical cores', () => {
    expect(maxSlots({ env: {}, cpus: 16, freeMb: 100_000 })).toBe(4);
    expect(maxSlots({ env: {}, cpus: 16, freeMb: 3000 })).toBe(1);
    expect(maxSlots({ env: {}, cpus: 2, freeMb: 100_000 })).toBe(1);
    expect(maxSlots({ env: { UKIT_UVE_MAX_SLOTS: '2' }, cpus: 64, freeMb: 1 })).toBe(2);
  });

  it('per-key high-water telemetry: prediction uses the max sample +20 %, unknown keys get the conservative default, invalid samples are ignored', () => {
    expect(predictMemMb('suite-a', { env })).toBe(DEFAULT_MEM_ESTIMATE_MB);
    expect(DEFAULT_MEM_ESTIMATE_MB).toBeGreaterThanOrEqual(2048);
    expect(recordRss('suite-a', 500, { env })).toBe(true);
    expect(recordRss('suite-a', 900, { env })).toBe(true);
    expect(recordRss('suite-a', 400, { env })).toBe(true);
    expect(predictMemMb('suite-a', { env })).toBe(1080); // peak 900 * 1.2, not the mean
    expect(predictMemMb('suite-b', { env })).toBe(DEFAULT_MEM_ESTIMATE_MB); // another key has no history
    expect(recordRss('suite-a', Number.NaN, { env })).toBe(false);
    expect(recordRss('suite-a', -5, { env })).toBe(false);
    for (let i = 0; i < 12; i += 1) recordRss('suite-c', 100 + i, { env, keep: 3 });
    expect(JSON.parse(fs.readFileSync(path.join(slotsDir(env), 'rss-history.json'), 'utf8'))['suite-c']).toEqual([109, 110, 111]);
  });
});
