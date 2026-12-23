// @test-size medium
// Part 2 section 10: seven ways to schedule the same tests. The saved measurement (scripts/bench/uve-order-arms.mjs, one planted
// regression, one run per arm on a busy machine) is read here, and every mode is executed again by the shipped runner on a small
// project, so that a mode which loses a failure, ignores its workers or stops asking for a lease is caught here too.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { planBatches } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { acquireLease, decideSlots } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';
import { failingFiles, makeRepo, PRODUCT, REPO } from './l2-project.mjs';

const ev = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l2-scheduling.json'), 'utf8')).run;
const { twoSessions, ...arms } = ev.scheduling.arms;
const FAILS = ['tests/colour.test.js']; const SUITE = Object.keys(PRODUCT).filter((f) => f.endsWith('.test.js')).sort();
const inventory = (files) => ({ files, caseCounts: new Map(files.map((f) => [f, 1])), ids: null });
let p; const r = {};
const modes = { sequential: [['--batch-files', '4']], fixedWorkers: [['--batch-files', '4', '--workers', '3']], resourceAware: [['--batch-files', '4'], { UKIT_UVE_RESOURCE_COORDINATOR: '1', UKIT_UVE_RESOURCE_SLOTS: '2' }], fixtureAffinity: [['--batch-files', '4', '--workers', '3', '--fixture-affinity']], predictivePriority: [['--batch-files', '4', '--focus', 'tests/title.test.js']] };
beforeAll(async () => {
  p = await makeRepo();
  p.write('src/ui/colour.js', "export const colour = () => 'red';\n"); p.git('commit', '-qam', 'regression');
  for (const [k, [args, env]] of Object.entries(modes)) { fs.rmSync(p.abs('.ukit/storage/test-batches/history.json'), { force: true }); r[k] = (await p.cli(['run', ...args], env)).json; }
}, 400_000);
afterAll(() => p?.cleanup());
const ranAll = (x) => { expect(Object.keys(x.fileResults).sort()).toEqual(SUITE); expect(failingFiles(x)).toEqual(FAILS); expect(x.verdict).toBe('FAIL'); };
// the test files of the batch that ran first, from the report the test framework wrote for it
const firstBatch = (x) => { const runs = p.abs(`.ukit/storage/test-batches/runs/${x.runId}`); const d = fs.readdirSync(runs).filter((n) => /^batch-/.test(n)).sort()[0]; return JSON.parse(fs.readFileSync(path.join(runs, d, 'report.json'), 'utf8')).testResults.map((t) => path.relative(p.root, t.name).replace(/\\/g, '/')); };
const measured = (name) => { const a = arms[name]; expect(a.verdict).toBe('FAIL'); expect(a.failing).toEqual([...ev.scheduling.fault.failing].sort()); return a; };

describe('UVE part 2: scheduling, measured', () => {
  it('UVE-P2:L235 sequential execution runs one file at a time and finds the regression', () => {
    expect(measured('sequential').workers).toBe(1); ranAll(r.sequential); expect(r.sequential.workers).toBe(1); expect(r.sequential.batchDetail.length).toBeGreaterThanOrEqual(SUITE.length / 4);
  });
  it('UVE-P2:L236 the test framework left to itself was the fastest arm and used about three times the memory of one worker', () => {
    const a = measured('naiveParallel'); expect(a.workers).toMatch(/^framework default/);
    expect(a.wallMs).toBe(Math.min(...Object.values(arms).map((x) => x.wallMs)));
    expect(a.peakTreeRssMb).toBe(Math.max(...Object.values(arms).map((x) => x.peakTreeRssMb))); expect(a.peakTreeRssMb / arms.sequential.peakTreeRssMb).toBeGreaterThan(2.5);
  });
  it('UVE-P2:L237 a fixed number of workers is honoured, takes fewer batches and finds the same failure', () => {
    const a = measured('fixedWorkers'); expect(a.workers).toBe(4); expect(a.wallMs).toBeLessThan(arms.sequential.wallMs);
    ranAll(r.fixedWorkers); expect(r.fixedWorkers.workers).toBe(3); expect(r.fixedWorkers.batchDetail.length).toBeLessThan(r.sequential.batchDetail.length);
  });
  it('UVE-P2:L238 resource-aware execution takes its workers from the shared machine budget and says why it got that many', () => {
    const a = measured('resourceAware'); expect(a.workerLease).toMatchObject({ slots: 1, budget: 4 }); expect(a.workerLease.reason).toMatch(/^load /); expect(a.workers).toBe(1);
    ranAll(r.resourceAware); const l = r.resourceAware.workerLease; expect(l.budget).toBe(2); expect([1, 2]).toContain(l.slots); expect(l.reason).toBeTruthy(); expect(r.resourceAware.workers).toBe(l.slots);
    expect(r.sequential.workerLease ?? null).toBe(null);
  });
  it('UVE-P2:L239 fixture-affinity scheduling keeps files that share a setup in the same batch', () => {
    measured('fixtureAffinity'); ranAll(r.fixtureAffinity);
    const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/d.test.js']; const affinity = new Map(files.map((f, i) => [f, { key: i % 2 ? 'db' : 'web', risky: false }]));
    expect(planBatches(inventory(files), { batchFiles: 4, affinity }).map((b) => b.files)).toEqual([[files[1], files[3]], [files[0], files[2]]]);
    expect(planBatches(inventory(files), { batchFiles: 4 }).map((b) => b.files)).toEqual([files]);
  });
  it('UVE-P2:L240 historical-duration scheduling starts the longest files first, side by side', () => {
    measured('historicalDuration');
    const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/d.test.js']; const ms = [1000, 90_000, 2000, 88_000];
    const got = planBatches(inventory(files), { batchFiles: 4, workers: 2, history: { files: Object.fromEntries(files.map((f, i) => [f, { ms: ms[i] }])) } });
    expect(got[0].files.slice(0, 2)).toEqual([files[1], files[3]]); expect(got.flatMap((b) => b.files).sort()).toEqual(files);
  });
  it('UVE-P2:L241 predictive-priority scheduling runs the predicted files in the first batch and still runs the rest', () => {
    measured('predictivePriority'); ranAll(r.predictivePriority);
    expect(firstBatch(r.predictivePriority)).toContain('tests/title.test.js'); expect(firstBatch(r.sequential)).not.toContain('tests/title.test.js');
  });
  it('UVE-P2:L243 UVE-P2:L244 UVE-P2:L245 UVE-P2:L246 UVE-P2:L248 wall time, CPU seconds, peak and lowest free memory and processes were recorded for every arm', () => {
    expect(Object.keys(arms)).toHaveLength(7);
    for (const a of Object.values(arms)) {
      for (const k of ['wallMs', 'cpuS', 'peakTreeRssMb', 'minAvailableMb', 'peakProcesses']) expect(a[k], k).toBeGreaterThan(0);
      expect(a.processesSeen).toBeGreaterThanOrEqual(a.peakProcesses); expect(a.minAvailableMb).toBeLessThan(ev.ramGB * 1024);
    }
    expect(arms.naiveParallel.peakProcesses).toBeGreaterThan(arms.sequential.peakProcesses);
  });
  it('UVE-P2:L250 no arm lost a worker in the measurement or here', () => {
    for (const a of Object.values(arms)) expect(a.workerCrashes).toBe(0);
    for (const x of Object.values(r)) { expect(x.infraFailures).toEqual([]); expect(x.batchDetail.every((b) => b.complete)).toBe(true); }
  });
  it('UVE-P2:L251 two sessions at once: asking for a share of the machine kept memory at under a third, at the price of time, and nobody waits for a lease', () => {
    const { fixedWorkers: free, resourceAware: shared } = twoSessions;
    for (const s of [free, shared]) for (const x of s.runs) expect(x.failing).toEqual([...ev.scheduling.fault.failing].sort());
    expect(shared.peakTreeRssMb * 3).toBeLessThan(free.peakTreeRssMb); expect(shared.wallMs).toBeGreaterThan(free.wallMs);
    const env = { ...p.env, HOME: p.abs('.home/lease'), USERPROFILE: p.abs('.home/lease') }; const profile = { budget: 4, logicalCores: 8, availableMemMb: 64_000 }; const take = () => acquireLease({ env, profile, loadavg: () => [0, 0, 0], installHandlers: false });
    const t0 = Date.now(); const a = take(); const b = take(); const c = take();
    expect([a.slots, b.slots, c.slots]).toEqual([4, 1, 1]); expect(b).toMatchObject({ held: 4, holders: 1 }); expect(Date.now() - t0).toBeLessThan(2000);
    for (const x of [a, b, c]) expect(x.release()).toBe(true);
    const again = take(); expect(again).toMatchObject({ slots: 4, holders: 0 }); again.release();
  });
  it('UVE-P2:L252 the time to the first regression was recorded for every arm, and one worker met it first', () => {
    for (const a of Object.values(arms)) { expect(a.timeToFirstRegressionMs).toBeGreaterThan(0); expect(a.timeToFirstRegressionMs).toBeLessThanOrEqual(a.wallMs); }
    expect(arms.sequential.timeToFirstRegressionMs).toBe(Math.min(...Object.values(arms).map((a) => a.timeToFirstRegressionMs)));
  });
  it('UVE-P2:L253 idle processors do not win workers when memory or disk is short, or when other work already loads the machine', () => {
    const idle = { requested: 8, budget: 8, logicalCores: 16, load1: 0, perWorkerMb: 500, perWorkerDiskMb: 100 };
    expect(decideSlots({ ...idle, availableMemMb: 64_000, availableDiskMb: 64_000 }).slots).toBe(8);
    expect(decideSlots({ ...idle, availableMemMb: 1500, availableDiskMb: 64_000 })).toMatchObject({ slots: 3, reason: expect.stringContaining('memory') });
    expect(decideSlots({ ...idle, availableMemMb: 64_000, availableDiskMb: 200 })).toMatchObject({ slots: 2, reason: expect.stringContaining('disk') });
    expect(decideSlots({ ...idle, load1: 25, availableMemMb: 64_000 }).slots).toBe(1);
  });
});
