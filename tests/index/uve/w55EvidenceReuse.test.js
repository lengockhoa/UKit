// V5-12 (faster verified completion): the verification plan reuses still-valid proof from unchanged inputs, scopes
// fresh execution to what a change can affect, and invalidates reuse after a candidate/requirement/environment change.
import { describe, it, expect, afterEach } from 'vitest';
import {
  buildPlan as buildPlanRaw, recordEvidence, selectExecution, gateForPurpose, reconcileReceipt, applyRanker,
  planStillCurrent, renderPlan, explainFile, fileResultsOf,
} from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = (files = BASIC) => { const p = makeProject(files); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const okResult = () => ({ count: 2, passed: 2, failed: 0, collectionError: false, batchComplete: true, batchExit: 0, durationMs: 4 });
const plan = (p, changed, extra = {}) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null, ...extra });
const statuses = (pl) => Object.fromEntries(Object.entries(pl.files).map(([f, v]) => [f, v.status]));
// run the required tests (simulated passing receipt) and record their evidence
function runAndRecord(p, pl, runId = 'run-1') {
  const req = Object.keys(pl.files).filter((f) => pl.files[f].status === 'required');
  const summary = { runId, verdict: 'PASS', fileResults: Object.fromEntries(req.map((f) => [f, okResult()])) };
  return recordEvidence(p.root, pl, summary, req, { index: p.index() });
}

describe('V5-12 reuse of unchanged evidence', () => {
  // V5-12 #97
  // V5-12 #158
  // V5-12 #219
  // V5-12 #166
  it('a passing result on unchanged inputs is reused as cached instead of re-executed', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const first = plan(p, ['src/leaf.js']);
    expect(statuses(first)).toMatchObject({ 'tests/a.test.js': 'required', 'tests/b.test.js': 'required' });
    expect(runAndRecord(p, first).written).toBe(2);
    const second = plan(p, ['src/leaf.js']);
    expect(statuses(second)).toMatchObject({ 'tests/a.test.js': 'cached', 'tests/b.test.js': 'cached' });
    expect(second.files['tests/a.test.js'].reasons[0]).toMatch(/^valid evidence [0-9a-f]{12} \(run run-1\)$/);
    expect(second.counts.required).toBe(0);
  });

  // V5-12 #450
  // V5-12 #251
  // V5-12 #274
  it('a new change re-requires only the tests it reaches; proof for unaffected tests stays usable', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    runAndRecord(p, plan(p, ['src/leaf.js']));
    p.write('src/mid.js', "import { leaf } from './leaf.js';\nexport const mid = leaf + 5;\n");
    const pl = plan(p, ['src/leaf.js', 'src/mid.js']);
    // b imports top -> mid: its closure changed, so it must run; a only imports leaf: its proof still holds
    expect(statuses(pl)).toMatchObject({ 'tests/a.test.js': 'cached', 'tests/b.test.js': 'required', 'tests/c.test.js': 'unaffected', 'tests/d.test.js': 'unaffected' });
  });

  // V5-12 #76
  // V5-12 #137
  // V5-12 #207
  // V5-12 #268
  it('reuse is invalidated by a candidate change, a shared input change or an environment change', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    runAndRecord(p, plan(p, ['src/leaf.js']));
    p.write('src/leaf.js', 'export const leaf = 3;\n'); // candidate changed
    expect(statuses(plan(p, ['src/leaf.js']))['tests/a.test.js']).toBe('required');
    const p2 = mk(); p2.write('src/leaf.js', 'export const leaf = 2;\n');
    runAndRecord(p2, plan(p2, ['src/leaf.js']));
    p2.write('vitest.config.js', 'export default {};\n'); // shared input changed
    const sh = plan(p2, ['src/leaf.js', 'vitest.config.js']);
    expect(sh.forcedAll[0]).toMatch(/^shared-input-changed: vitest.config.js/);
    expect(sh.counts.required).toBe(sh.universe);
    const env = plan(p2, ['src/leaf.js'], { lastEnv: { node: 'v0.0.1', platform: 'other' } }); // environment changed
    expect(env.forcedAll[0]).toMatch(/^environment-changed/);
    expect(env.counts.cached).toBe(0);
  });

  // V5-12 #138
  // V5-12 #233
  it('a tree that moved between plan and record yields no reusable proof for the moved inputs', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    expect(planStillCurrent(p.root, pl)).toBe(true);
    p.write('src/leaf.js', 'export const leaf = 9;\n');
    expect(planStillCurrent(p.root, pl)).toBe(false);
    const r = runAndRecord(p, pl);
    expect(r.written).toBe(0);
    expect(r.invalidated.sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
  });
});

describe('V5-12 scoping and final gates', () => {
  // V5-12 #113
  // V5-12 #52
  // V5-12 #266
  it('fresh execution is scoped to the import closure of the change; every discovered test is accounted for', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = plan(p, ['src/other.js']);
    expect(statuses(pl)).toEqual({ 'tests/a.test.js': 'unaffected', 'tests/b.test.js': 'unaffected', 'tests/c.test.js': 'required', 'tests/d.test.js': 'unaffected' });
    expect(pl.counts.required + pl.counts.cached + pl.counts.unaffected + pl.counts.executed).toBe(pl.universe);
    expect(explainFile(pl, 'tests/c.test.js')).toMatch(/^tests\/c.test.js: required\n {2}- .*other\.js/);
  });

  // V5-12 #126
  it('a change that crosses modules keeps every dependent test required', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 7;\n');
    const pl = plan(p, ['src/leaf.js']);
    expect(pl.files['tests/b.test.js'].status).toBe('required');
    expect(pl.files['tests/b.test.js'].reasons[0]).toMatch(/tests\/b.test.js -> src\/top.js -> src\/mid.js.*src\/leaf.js/);
  });

  // V5-12 #127
  // V5-12 #204
  // V5-12 #137
  // V5-12 #426
  // V5-12 #447
  it('release verification runs the full suite on the integrated candidate even when the reuse gate is open', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = plan(p, ['src/other.js']);
    const daily = selectExecution(pl, gateForPurpose({ open: true, reason: 'gate open' }, 'daily'));
    expect(daily.execute).toEqual(['tests/c.test.js']);
    const release = selectExecution(pl, gateForPurpose({ open: true, reason: 'gate open' }, 'release'));
    expect(release.gateOpen).toBe(false);
    expect(release.execute.sort()).toEqual(universeOf(p.root));
    expect(renderPlan(pl, release)).toMatch(/Gate closed: running the full set; would have skipped 3 unaffected test\(s\)/);
  });

  // V5-12 #258
  // V5-12 #269
  // V5-12 #309
  it('a plan or partial receipt is never accepted as proof: missing per-file results turn PASS into INCOMPLETE', () => {
    const r = reconcileReceipt(['tests/a.test.js', 'tests/b.test.js'], { verdict: 'PASS', fileResults: { 'tests/a.test.js': okResult() } });
    expect(r).toMatchObject({ verdict: 'INCOMPLETE', exitCode: 2, passed: ['tests/a.test.js'], problems: [{ file: 'tests/b.test.js', kind: 'missing-results' }] });
    const crash = reconcileReceipt(['tests/a.test.js'], { verdict: 'PASS', fileResults: { 'tests/a.test.js': { ...okResult(), batchComplete: false } } });
    expect(crash.problems[0].kind).toBe('incomplete-batch');
    expect(crash.verdict).toBe('INCOMPLETE');
  });

  // V5-12 #203
  // V5-12 #304
  it('per-file results are derived from the real runner batches, and only complete passing files become evidence', () => {
    const fr = fileResultsOf([{ files: ['tests/a.test.js', 'tests/b.test.js'], complete: true, exitCode: 1,
      results: [{ file: 'tests/a.test.js', outcome: 'passed' }, { file: 'tests/b.test.js', outcome: 'failed' }] }]);
    expect(fr['tests/a.test.js']).toMatchObject({ count: 1, passed: 1, failed: 0, batchExit: 1 });
    expect(fr['tests/b.test.js']).toMatchObject({ count: 1, failed: 1 });
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    // batch exit 1 (a sibling failed) => no evidence, not even for the file that passed
    const r = recordEvidence(p.root, pl, { runId: 'x', fileResults: fr }, ['tests/a.test.js', 'tests/b.test.js'], { index: p.index() });
    expect(r.written).toBe(0);
  });

  // V5-12 #165
  it('an advisory ranker may only add tests; removals are ignored and recorded', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = plan(p, ['src/other.js']);
    applyRanker(pl, { add: ['tests/d.test.js'], remove: ['tests/c.test.js'] });
    expect(pl.files['tests/c.test.js'].status).toBe('required');
    expect(pl.files['tests/d.test.js'].status).toBe('required');
    expect(pl.ranker).toEqual({ added: ['tests/d.test.js'], ignoredRemovals: ['tests/c.test.js'] });
  });

  // V5-12 #95
  // V5-12 #156
  // V5-12 #217
  it('without native impact authority nothing is skipped and the reason is stated', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = buildPlanRaw({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: p.index(), lastEnv: null });
    expect(pl.authority).toBe('conservative-fallback');
    expect(pl.counts.unaffected).toBe(0);
    expect(pl.files['tests/d.test.js'].reasons[0]).toBe('native-unavailable');
  });
});
