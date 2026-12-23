// @test-size medium
// Part 2 section 4: six orders of the same tests, really executed on planted faults (scripts/bench/uve-order-arms.mjs). The saved
// raw rows are recomputed here, and the orders that need no timing history are produced again by the shipped ranking on the same
// generated project and compared with what the measurement saw.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mean, ordersFor, prepare, summarizeRanking } from '../../../scripts/bench/uve-order-arms.mjs';
import { buildPlan, loadIndex } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { REPO } from './l2-project.mjs';

const ev = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l2-ranking.json'), 'utf8'));
const faults = [...ev.broad.ranking.faults, ...ev.narrow.ranking.faults]; const FILES = ev.narrow.ranking.suiteFiles;
// the generated project gained five isolated tests between the two series: only the later one can be replayed on today's
const today = ev.narrow.ranking.faults;
const pos = (list, arm) => mean(list.map((f) => f.arms[arm].firstFailure.position));
const DAY = 86_400_000;
let dir; let p;
beforeAll(async () => { dir = fs.realpathSync(fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'l2-rank-'))); p = await prepare(path.join(dir, 'p'), 1200); }, 300_000);
afterAll(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });
const replay = (f, now = f.now) => ordersFor({ universe: p.universe, items: p.items, changed: f.file, history: {}, failures: {}, now, seed: 7 + f.step }).orders;

describe('UVE part 2: predictive ranking, measured', () => {
  it('fifteen planted faults, each caught by real failing tests, were run under all six orders', () => {
    expect(faults).toHaveLength(15); expect(p.universe).toHaveLength(FILES);
    for (const f of faults) { expect(Object.keys(f.arms)).toEqual(['existing', 'random', 'shortest', 'dependency', 'history', 'combined']); expect(f.failing.length).toBeGreaterThan(0); for (const a of Object.values(f.arms)) expect(f.failing).toContain(a.firstFailure.file); }
  });
  it.each([['UVE-P2:L102 the existing order', 'existing'], ['UVE-P2:L103 a random order', 'random'], ['UVE-P2:L105 the dependency-distance order', 'dependency']])('%s is reproduced here and meets its first failing test where the measurement did', (_t, arm) => {
    for (const f of today) { const o = replay(f)[arm]; expect([...o].sort()).toEqual([...p.universe]); expect({ at: `${f.file}:${f.line}`, position: o.findIndex((x) => f.failing.includes(x)) + 1 }).toEqual({ at: `${f.file}:${f.line}`, position: f.arms[arm].firstFailure.position }); }
  });
  it('UVE-P2:L104 shortest-test-first really starts with the quickest tests', () => {
    const history = { files: Object.fromEntries(p.universe.map((f, i) => [f, { ms: 1000 - i, hash: 'x' }])) };
    const o = ordersFor({ universe: p.universe, items: p.items, changed: 'src/core/util0.js', history, failures: {}, now: DAY, seed: 1 }).orders.shortest;
    expect(o).toEqual([...p.universe].reverse());
    expect(pos(ev.narrow.ranking.faults, 'shortest')).toBeGreaterThan(pos(ev.narrow.ranking.faults, 'dependency'));
  });
  it('UVE-P2:L106 the failure-history order learns only from earlier faults and puts what failed before in front', () => {
    for (const run of [ev.broad.ranking.faults, ev.narrow.ranking.faults]) { expect(run[0].trainedOnFailuresBefore).toBe(0); for (const f of run.slice(1)) { expect(f.trainedOnFailuresBefore).toBeGreaterThan(0); expect(f.newestTraining).toBeLessThan(f.now); } }
    const [first, ...later] = ev.narrow.ranking.faults; expect(first.arms.history.firstFailure.position).toBeGreaterThan(1); for (const f of later) expect(f.arms.history.firstFailure.position).toBe(1);
    const old = p.universe.at(-1); const o = ordersFor({ universe: p.universe, items: p.items, changed: 'src/core/util0.js', history: {}, failures: { [old]: [DAY] }, now: 2 * DAY, seed: 1 }).orders;
    expect(o.history[0]).toBe(old);
  });
  it('UVE-P2:L107 the combined order puts tests close to the change first and lets history break ties', () => {
    const f = ev.narrow.ranking.faults[0]; const near = replay(f).combined.slice(0, f.failing.length); expect([...near].sort()).toEqual([...f.failing].sort());
    const last = [...f.failing].sort().at(-1); const o = ordersFor({ universe: p.universe, items: p.items, changed: f.file, history: {}, failures: { [last]: [f.now - DAY] }, now: f.now, seed: 1 }).orders;
    expect(o.combined[0]).toBe(last);
  });
  it('UVE-P2:L109 UVE-P2:L110 UVE-P2:L112 time to the first failing test, time to the first actionable one, CPU and memory are the means of the raw runs', () => {
    const rss = faults.flatMap((f) => Object.values(f.arms).map((a) => a.peakTreeRssMb)); expect(rss.filter((x) => x === 0).length).toBeLessThanOrEqual(1); // one run ended before the sampler saw it
    expect(Math.min(...rss.filter(Boolean))).toBeGreaterThan(50);
    for (const run of [ev.broad.ranking, ev.narrow.ranking]) {
      expect(summarizeRanking(run.faults, run.suiteFiles)).toEqual(run.summary);
      for (const f of run.faults) for (const a of Object.values(f.arms)) { expect(a.firstFailure.ms).toBeGreaterThan(0); expect(a.actionable.ms).toBeGreaterThanOrEqual(a.firstFailure.ms); expect(a.cpuS).toBeGreaterThan(0); expect(a.filesRun).toBe(a.actionable.position); }
    }
  });
  it('UVE-P2:L111 a whole run costs the same work and finds the same failures under every order', () => {
    const t = ev.totals.totals; const arms = Object.values(t.arms); expect(Object.keys(t.arms)).toEqual(Object.keys(faults[0].arms));
    for (const a of arms) { expect(a.filesRun).toBe(FILES); expect(a.wallMs).toBeGreaterThan(0); expect(a.failing).toEqual(arms[0].failing); expect(a.failing.length).toBeGreaterThan(0); }
    const cpu = arms.map((a) => a.cpuS); expect(Math.max(...cpu) / Math.min(...cpu)).toBeLessThan(1.5); // an order moves work, it does not remove any
  });
  it('UVE-P2:L113 computing the order costs far less than one test file', () => {
    for (const f of faults) expect(f.rankOverheadMs).toBeLessThan(Math.min(...Object.values(f.arms).map((a) => a.firstFailure.ms / a.firstFailure.position)) / 10);
    const f = today[0]; replay(f); expect(ordersFor({ universe: p.universe, items: p.items, changed: f.file, history: {}, failures: {}, now: DAY, seed: 1 }).overheadMs).toBeLessThan(250);
  });
  it('UVE-P2:L114 the score is checked against what really failed: better than the base rate where few tests fail, worse where most do', () => {
    const narrow = ev.narrow.ranking.summary.calibration; expect(narrow.points).toBe(3 * FILES); expect(narrow.brier).toBeLessThan(narrow.brierOfBaseRate);
    const zero = narrow.bins[0]; expect(zero.observedFailureRate).toBe(0); // "cannot be reached" never failed
    const broad = ev.broad.ranking.summary.calibration; expect(broad.brier).toBeGreaterThan(broad.brierOfBaseRate);
    for (const b of narrow.bins.slice(1).filter((x) => x.n)) expect(b.observedFailureRate).toBeGreaterThanOrEqual(b.meanScore); // the score is a lower bound, not a probability
  });
  it('UVE-P2:L115 as the project changes, the dependency and combined orders keep their position while the order from history alone moves', () => {
    for (const run of [ev.broad.ranking, ev.narrow.ranking]) for (const arm of ['dependency', 'combined']) for (const f of run.faults) expect(f.arms[arm].firstFailure.position).toBe(1);
    const h = ev.narrow.ranking.summary.arms.history; expect(h.positionEarly).toBeGreaterThan(h.positionLate);
  });
  it('UVE-P2:L682 for all fifteen faults the shipped local rule ran exactly the failing tests first, before any passing one; no other order did that without learning, and the plain file order was as quick only to the first failure', () => {
    for (const f of faults) expect(f.arms.dependency.positionOfLastFailing, f.file).toBe(f.failing.length);
    for (const arm of ['random', 'shortest']) { expect(pos(faults, arm)).toBeGreaterThan(2 * pos(faults, 'dependency')); expect(mean(faults.map((f) => f.arms[arm].firstFailure.ms))).toBeGreaterThan(2 * mean(faults.map((f) => f.arms.dependency.firstFailure.ms))); }
    const last = (arm) => mean(faults.map((f) => f.arms[arm].positionOfLastFailing));
    for (const arm of ['existing', 'random', 'shortest', 'history']) expect(last('dependency'), arm).toBeLessThan(last(arm));
    expect(pos(faults, 'existing')).toBe(1); // the plain order was as quick to the first failure on this project: its first file fails for every fault
    for (const f of today) { const front = replay(f).dependency.slice(0, f.arms.dependency.positionOfLastFailing); for (const x of f.failing) expect(front).toContain(x); }
  });
  it('UVE-P2:L118 UVE-P2:L119 learning from history found no failure sooner than the dependency order, so the shipped plan uses the fixed rule: no model, same input, same order', () => {
    expect(pos(faults, 'combined')).toBe(pos(faults, 'dependency')); // the measurement: no gain
    const f = ev.narrow.ranking.faults[0]; const abs = path.join(p.dir, f.file); const orig = fs.readFileSync(abs, 'utf8');
    try {
      fs.writeFileSync(abs, `${orig}\n// changed\n`);
      const index = loadIndex(p.dir); index.generatedAtMs = Date.now() + 60_000; for (const x of index.files) if (x.filePath === f.file) x.sha256 = null; // the edit adds a comment only
      const make = () => buildPlan({ root: p.dir, changed: [f.file], universe: p.universe, index });
      const a = make(); expect(a.order.slice(0, f.failing.length).sort()).toEqual([...f.failing].sort());
      const store = path.join(p.dir, '.ukit/storage/test-batches'); fs.mkdirSync(store, { recursive: true });
      fs.writeFileSync(path.join(store, 'history.json'), JSON.stringify({ files: Object.fromEntries(p.universe.map((u, i) => [u, { ms: i * 100, failures: [DAY] }])) }));
      expect(make().order).toEqual(a.order); // learned data does not move it
    } finally { fs.writeFileSync(abs, orig); }
  });
});
