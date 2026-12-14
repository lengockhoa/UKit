// @test-size medium
// Batch 9 (UVE selection classification): exhaustive accounting, conservative required set, reasons, receipt. 18 cases after it.each expansion, temp fs only.
import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan, assertInvariant, STATUSES, selectExecution, reconcileReceipt, renderPlan, applyRanker } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const mk = (files = BASIC) => { const p = makeProject(files); projects.push(p); return p; };
const plan = (p, changed, impact, extra = {}) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null,
  impact: impact === undefined ? nativeProvesAll(universeOf(p.root), { producerVersion: '7' }) : impact, ...extra });
const st = (pl) => Object.fromEntries(Object.entries(pl.files).map(([k, v]) => [k, v.status]));

describe('classification is exclusive, exhaustive and reasoned (w181)', () => {
  it('every discovered test has exactly one status and the counts sum to the universe', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    expect(Object.keys(pl.files).sort()).toEqual(universeOf(p.root));
    expect(Object.values(pl.files).every((f) => STATUSES.includes(f.status))).toBe(true);
    const c = pl.counts;
    expect(c.required + c.cached + c.unaffected + c.executed).toBe(pl.universe);
  });
  it('assertInvariant refuses a missing, extra or unknown-status entry', () => {
    const files = { 'a.test.js': { status: 'required' }, 'b.test.js': { status: 'unaffected' } };
    expect(assertInvariant(['a.test.js', 'b.test.js'], files)).toMatchObject({ required: 1, unaffected: 1 });
    expect(() => assertInvariant(['a.test.js', 'b.test.js', 'c.test.js'], files)).toThrow(/invariant/);
    expect(() => assertInvariant(['a.test.js'], files)).toThrow(/invariant/);
    expect(() => assertInvariant(['a.test.js', 'b.test.js'], { ...files, 'b.test.js': { status: 'maybe' } })).toThrow(/invariant/);
  });
  it('every test carries a machine-readable non-empty reason, native proofs name the producer', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    for (const f of Object.values(pl.files)) { expect(f.reasons.length).toBeGreaterThan(0); expect(f.reasons.every((r) => typeof r === 'string' && r.length > 0)).toBe(true); }
    expect(pl.files['tests/c.test.js'].reasons[0]).toContain('producer 7');
    expect(pl.files['tests/a.test.js'].reasons.join(' ')).toContain('src/leaf.js');
    expect(pl.files['tests/b.test.js'].reasons.join(' ')).toMatch(/tests\/b\.test\.js -> src\/top\.js -> src\/mid\.js/);
  });
  it('changed transitive source dependencies make dependents required; unrelated tests are native-proven unaffected', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    expect(st(plan(p, ['src/leaf.js']))).toEqual({ 'tests/a.test.js': 'required', 'tests/b.test.js': 'required', 'tests/c.test.js': 'unaffected', 'tests/d.test.js': 'unaffected' });
  });
  it('a modified test file is required; a newly discovered test unknown to the index is required', () => {
    const p = mk(); const index = p.index();
    p.write('tests/d.test.js', '// edited\n'); p.write('tests/new.test.js', '// brand new\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['tests/d.test.js'], index, lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
    expect(pl.files['tests/d.test.js']).toMatchObject({ status: 'required', reasons: ['test file changed'] });
    expect(pl.files['tests/new.test.js'].status).toBe('required');
    expect(pl.files['tests/new.test.js'].reasons[0]).toMatch(/^not-in-index/);
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
  });
  it.each(['vitest.config.js', 'tests/fixtures/data.json', 'tests/helpers/util.js', 'package.json', 'yarn.lock', 'tests/setup.js'])('shared runner/fixture/config change %s forces every test required', (file) => {
    const p = mk(); p.write(file, 'changed\n');
    const pl = plan(p, [file]);
    expect(pl.forcedAll.join(' ')).toContain('shared-input-changed');
    expect(Object.values(pl.files).every((f) => f.status === 'required')).toBe(true);
    expect(pl.counts.unaffected).toBe(0);
  });
});

describe('only a certain native proof excludes a test (w181)', () => {
  const changeLeaf = () => { const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n'); return p; };
  it('no native answer: JS closure hint alone never makes a test unaffected', () => {
    const p = changeLeaf();
    const pl = plan(p, ['src/leaf.js'], null);
    expect(pl.counts.unaffected).toBe(0);
    expect(pl.authority).toBe('conservative-fallback');
    expect(pl.files['tests/c.test.js']).toMatchObject({ status: 'required', jsHint: 'unaffected' });
    expect(pl.files['tests/c.test.js'].reasons[0]).toBe('native-unavailable');
  });
  it('uncertain / js-fallback native answers keep everything the closure cannot prove required', () => {
    const p = changeLeaf(); const u = universeOf(p.root);
    for (const impact of [nativeProvesAll(u, { uncertain: true }), nativeProvesAll(u, { plan: { fullRequired: true, affectedTests: [] } }), nativeProvesAll(u, { authority: 'js', backend: 'js' }), nativeProvesAll(u, { ok: false })]) {
      const pl = plan(p, ['src/leaf.js'], impact);
      expect(pl.counts.unaffected).toBe(0);
      expect(pl.authority).toBe('conservative-fallback');
    }
  });
  it('native proof cannot exclude a test the import closure reaches', () => {
    const p = changeLeaf();
    const pl = plan(p, ['src/leaf.js']);
    expect(pl.files['tests/a.test.js'].status).toBe('required');
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
  });
  it('unresolved imports, non-literal dynamic loads and missing index stay conservative', () => {
    const p = mk({ ...BASIC, 'tests/dyn.test.js': "import './nope-missing.js';\n" });
    const idx = p.index();
    p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: idx, lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
    expect(pl.files['tests/dyn.test.js'].status).toBe('required');
    p.write('src/other.js', 'export const other = await import(name);\n');
    const pl2 = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
    expect(pl2.forcedAll.join(' ')).toContain('non-literal-dynamic-load-in-changed-file');
    expect(Object.values(pl2.files).every((f) => f.status === 'required')).toBe(true);
    const pl3 = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: { ok: false, reason: 'stale' }, lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
    expect(pl3.counts.unaffected).toBe(0);
  });
});

describe('selection and receipt honesty (w181)', () => {
  it('a gated-open run skips only proven-unaffected tests; wouldSkip/cached are reported apart from executed ones', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    const open = selectExecution(pl, { open: true, reason: 't' });
    expect(open.execute.sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    expect(open.skipped.sort()).toEqual(['tests/c.test.js', 'tests/d.test.js']);
    const closed = selectExecution(pl, { open: false, reason: 't' });
    expect(closed.execute).toHaveLength(4); expect(closed.skipped).toEqual([]); expect(closed.wouldSkip).toHaveLength(2);
    const text = renderPlan(pl, open);
    expect(text).toContain('Required fresh execution: 2'); expect(text).toContain('Proven unaffected: 2');
  });
  it('PASS is refused when a planned test lacks complete results; only complete results are listed as passed', () => {
    const ok = { count: 3, passed: 3, failed: 0, batchComplete: true, batchExit: 0 };
    const summary = { verdict: 'PASS', fileResults: { 'a.test.js': ok, 'b.test.js': { ...ok, count: 0 }, 'c.test.js': { ...ok, batchComplete: false }, 'd.test.js': { ...ok, collectionError: true } } };
    const r = reconcileReceipt(['a.test.js', 'b.test.js', 'c.test.js', 'd.test.js', 'e.test.js'], summary);
    expect(r.verdict).toBe('INCOMPLETE'); expect(r.exitCode).toBe(2);
    expect(r.passed).toEqual(['a.test.js']);
    expect(r.problems.map((x) => x.kind).sort()).toEqual(['collection-error', 'incomplete-batch', 'missing-results', 'missing-results']);
    expect(reconcileReceipt(['a.test.js'], { verdict: 'PASS', fileResults: { 'a.test.js': ok } })).toMatchObject({ verdict: 'PASS', exitCode: 0 });
  });
  it('ranking adds but never removes: applyRanker ignores removals of required tests and unknown files', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    const before = st(pl);
    applyRanker(pl, { add: ['tests/ghost.test.js'], remove: ['tests/a.test.js', 'tests/b.test.js'] });
    expect(st(pl)).toEqual(before);
    expect(pl.ranker.ignoredRemovals).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    applyRanker(pl, { add: ['tests/c.test.js'] });
    expect(pl.files['tests/c.test.js'].status).toBe('required');
    expect(pl.order).toContain('tests/c.test.js');
  });
});
