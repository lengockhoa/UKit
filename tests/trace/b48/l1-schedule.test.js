// Lane 1: the machine-wide queue as the shipped runner uses it. Several real CLI runs share one slot directory; this process
// holds the only slot until they are all queued, so the order in which they run is decided by the shipped scheduler alone.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { afterAll, describe, expect, it } from 'vitest';
import { acquireSlot, readMemory } from '../../../template_project/.claude/ukit/index/uve-slots.mjs';
import { planBatches } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { project, until } from './l1-kit.js';

const open = [];
afterAll(() => { for (const p of open) p.cleanup(); });
const one = { 'tests/a.test.js': "import { it, expect } from 'vitest';\nit('a', () => expect(1).toBe(1));\n" };
async function projects(n, files = one) { const ps = []; for (let i = 0; i < n; i += 1) { const p = await project(files, { index: false }); open.push(p); ps.push(p); } return ps; }
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const list = (d, ext) => (fs.existsSync(d) ? fs.readdirSync(d).filter((n) => n.endsWith(ext)) : []);

/** A machine with one slot, held by this process until `free()`. */
async function machine(home) {
  const dir = path.join(home, 'slots'); fs.mkdirSync(dir, { recursive: true });
  const env = { UKIT_UVE_SLOTS: '1', UKIT_UVE_SLOTS_DIR: dir, UKIT_UVE_MAX_SLOTS: '1', UKIT_RELEASE_VERIFY: '', UKIT_VERIFY_PROGRESS_FILE: '' };
  const held = await acquireSlot({ project: 'holder', env, installHandlers: false, memEstimateMb: 1 });
  const queue = path.join(dir, 'queue');
  const waiting = () => list(queue, '.q').sort().flatMap((n) => { try { return [json(path.join(queue, n))]; } catch { return []; } });
  return {
    dir, env, waiting, free: held.release,
    /** Start a run and wait until it stands in the queue. */
    queue: async (p, extra = {}) => { const n = waiting().length; const r = p.start(['run'], { ...env, ...extra }); await until(() => waiting().length > n); return r; },
    order: () => fs.readFileSync(path.join(dir, 'metrics.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.project !== 'holder'),
  };
}
const finish = async (runs) => { for (const r of await Promise.all(runs.map((x) => x.done))) expect(r.body?.verdict, r.out.slice(0, 800)).toBe('PASS'); };

describe('order of waiting runs', () => {
  it('UVE:687 a release verification that arrives last runs before the ordinary runs already waiting, and says so in its record', async () => {
    const [a, b, rel] = await projects(3); const m = await machine(a.home);
    const runs = [await m.queue(a), await m.queue(b), await m.queue(rel, { UKIT_RELEASE_VERIFY: '1' })];
    expect(m.waiting().map((w) => w.priority)).toEqual(['normal', 'normal', 'release']);
    m.free(); await finish(runs);
    expect(m.order().map((x) => x.project)).toEqual([rel.root, a.root, b.root]);
  }, 240_000);

  it('UVE:687 a release run that arrives while the head of the queue reads the memory state still goes first', async () => {
    const [p] = await projects(1); const m = await machine(p.home); m.free(); const opt = { env: m.env, installHandlers: false, memEstimateMb: 1, pollMs: 20 };
    let release = null; let asked = 0; const free = { availableMb: 99999, source: 'test', pressure: 'normal' };
    const later = () => ((asked += 1) === 1 ? { availableMb: 0, source: 'test', pressure: 'critical' } : free); // it stands in the queue first, then may run
    const plain = await acquireSlot({ ...opt, project: 'plain', memory: () => { release ??= acquireSlot({ ...opt, project: 'rel', priority: 'release', memory: later }).then((s) => { s.release(); return s; }); return free; } });
    expect([plain.ok, (await release).ok]).toEqual([true, true]); plain.release();
    expect(m.order().map((x) => x.project)).toEqual(['rel', 'plain']);
  });

  it('UVE:687 UVE:688 an urgent run goes ahead only a bounded number of times in a row; then the oldest ordinary run is next', async () => {
    const [a, u] = await projects(2); const m = await machine(a.home);
    fs.writeFileSync(path.join(m.dir, 'state.json'), JSON.stringify({ consecutiveBoosts: 3 })); // three runs have just gone ahead of it
    const runs = [await m.queue(a), await m.queue(u, { UKIT_UVE_PRIORITY: 'urgent' })];
    expect(m.waiting().map((w) => w.priority)).toEqual(['normal', 'urgent']);
    m.free(); await finish(runs);
    expect(m.order().map((x) => x.project)).toEqual([a.root, u.root]);
  }, 240_000);

  it('UVE:686 a project with many waiting runs takes turns with a project that came later', async () => {
    const [busy, late] = await projects(2); const m = await machine(busy.home);
    const runs = [await m.queue(busy), await m.queue(busy), await m.queue(busy), await m.queue(late)];
    m.free(); await finish(runs);
    expect(m.order().map((x) => (x.project === late.root ? 'late' : 'busy'))).toEqual(['busy', 'late', 'busy', 'busy']);
  }, 300_000);
});

describe('what a run costs the rest of the machine', () => {
  it('UVE:698 UVE:699 the highest memory use of earlier runs, not their average, is what the next run asks for', async () => {
    const [p] = await projects(1); const m = await machine(p.home); m.free();
    const first = p.start(['run'], m.env); await finish([first]);
    const peaks = json(path.join(m.dir, 'rss-history.json')); const [key] = Object.keys(peaks);
    expect(peaks[key]).toEqual([Math.max(...(await first.done).body.batchDetail.map((b) => b.peakMb))]);
    fs.writeFileSync(path.join(m.dir, 'rss-history.json'), JSON.stringify({ [key]: [100, 900, 100, 100] }));
    const held = await acquireSlot({ project: 'holder', env: m.env, installHandlers: false, memEstimateMb: 1 });
    const second = await m.queue(p);
    expect(m.waiting()[0].memEstimateMb).toBe(1080); // 900 + 20 %; the average of the samples is 300
    held.release(); await finish([second]);
  }, 240_000);

  it('UVE:700 the first run measures a batch, and the next plan uses that figure instead of the estimate', async () => {
    const files = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`tests/f${i}.test.js`, one['tests/a.test.js']])); const [p] = await projects(1, files); const m = await machine(p.home); m.free();
    const first = p.start(['run'], m.env); await finish([first]); const b = (await first.done).body.batchDetail.find((x) => x.files === 5);
    const history = json(path.join(p.storage, 'history.json')); const got = Object.keys(files);
    expect(got.map((f) => [history.batchPeakMb[f], history.files[f].isolatedPeakMb])).toEqual(got.map(() => [b.peakMb, undefined])); // the batch's figure, never blamed on one file
    const plan = (h) => planBatches({ files: Object.keys(files), caseCounts: new Map(Object.keys(files).map((f) => [f, 1])), ids: null, duplicates: [] }, { workers: 5, history: h, targetBatchMb: 1536 })[0].workers;
    expect([plan({ files: {} }), plan(history)]).toEqual([3, Math.min(5, Math.floor(1536 / b.peakMb))]);
  }, 240_000);

  it('UVE:263 UVE:692 the memory state is read from this machine, on macOS from the system counters rather than the free pages alone', () => {
    const m = readMemory(); const total = os.totalmem() / 1048576;
    expect(m.availableMb).toBeGreaterThan(0); expect(m.availableMb).toBeLessThanOrEqual(total); expect(['normal', 'warn', 'critical']).toContain(m.pressure);
    if (process.platform !== 'darwin') { expect(m.source).toMatch(/^(cgroup-v[12]|os\.freemem)$/); return; }
    const page = (name) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(vm.stdout)[1]); const vm = spawnSync('vm_stat', { encoding: 'utf8' }); const size = Number(/page size of (\d+)/.exec(vm.stdout)[1]);
    const inactive = (page('Pages inactive') * size) / 1048576; // memory macOS gives back on demand, which os.freemem() leaves out
    expect([m.source, m.availableMb > inactive * 0.5]).toEqual(['vm_stat', true]);
  });

  it('UVE:683 UVE:684 UVE:695 a run leaves no process behind, needs no server, and touches no container or service manager', async () => {
    const [p] = await projects(1); const m = await machine(p.home); m.free();
    const bin = path.join(p.home, 'bin'); const log = path.join(p.home, 'called.log'); fs.mkdirSync(bin);
    for (const n of ['docker', 'orb', 'orbctl', 'podman', 'brew', 'launchctl', 'systemctl', 'service', 'pg_ctl', 'redis-server']) fs.writeFileSync(path.join(bin, n), `#!/bin/sh\necho ${n} >> '${log}'\n`, { mode: 0o755 });
    const env = { ...m.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
    spawnSync('docker', ['ps'], { env: { ...process.env, ...env } }); expect(fs.readFileSync(log, 'utf8')).toBe('docker\n'); // the trap works
    await finish([p.start(['run'], env)]);
    expect(fs.readFileSync(log, 'utf8')).toBe('docker\n');
    expect(m.order()).toHaveLength(1); // it did coordinate, through files alone
    expect([...list(m.dir, '.slot'), ...list(path.join(m.dir, 'queue'), '.q')]).toEqual([]);
    const ps = spawnSync('ps', ['-axww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); expect(ps.status).toBe(0);
    expect(ps.stdout.split('\n').filter((l) => l.includes(p.root))).toEqual([]);
  }, 240_000);
});

describe('how much runs at once inside one run', () => {
  const inv = (files) => ({ files, caseCounts: new Map(files.map((f) => [f, 1])), ids: null, duplicates: [] });
  const names = (n, d = 'tests') => Array.from({ length: n }, (_, i) => `${d}/f${i}.test.js`);

  it('UVE:697 more workers never put more fixture memory side by side than one batch may use', () => {
    const files = names(8); const history = { files: Object.fromEntries(files.map((f) => [f, { isolatedPeakMb: 600 }])) };
    for (const workers of [1, 2, 4, 8]) for (const b of planBatches(inv(files), { workers, history, targetBatchMb: 1536 })) expect(600 * Math.min(b.workers ?? 1, b.files.length)).toBeLessThanOrEqual(1536);
    const small = { files: Object.fromEntries(files.map((f) => [f, { isolatedPeakMb: 100 }])) };
    expect(planBatches(inv(files), { workers: 8, history: small, targetBatchMb: 1536 })[0].workers).toBe(8); // small files do run side by side
  });

  it('UVE:700 a file never measured counts with a conservative estimate, so many unknown files do not run side by side unchecked', () => {
    const files = names(12);
    for (const b of planBatches(inv(files), { workers: 12, targetBatchMb: 1536 })) expect(b.workers).toBeLessThanOrEqual(3); // 512 MB each
    const measured = { files: Object.fromEntries(files.map((f) => [f, { isolatedPeakMb: 100 }])) };
    expect(planBatches(inv(files), { workers: 12, history: measured, targetBatchMb: 1536 })[0].workers).toBe(12);
    const all = planBatches(inv(files), { workers: 12, targetBatchMb: 1536 }).flatMap((b) => b.files);
    expect([...all].sort()).toEqual([...files].sort());
  });

  it('UVE:696 browser and end-to-end files run one at a time whatever the number of workers', () => {
    const e2e = names(3, 'tests/e2e'); const files = [...names(4), ...e2e];
    for (const history of [undefined, { files: Object.fromEntries(files.map((f) => [f, { ms: 1000 }])) }]) { // before and after durations are known
      const batches = planBatches(inv(files), { workers: 6, history });
      for (const f of e2e) expect(batches.find((b) => b.files.includes(f))).toMatchObject({ files: [f], solo: true, workers: 1 });
      expect(batches.find((b) => b.files.includes('tests/f0.test.js')).files.length).toBeGreaterThan(1);
    }
  });
});
