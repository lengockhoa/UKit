import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan as buildPlanRaw, assertInvariant, applyRanker, countStatuses } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = (files = BASIC, o) => { const p = makeProject(files, o); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const plan = (p, changed, extra = {}) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null, ...extra });
const st = (pl) => Object.fromEntries(Object.entries(pl.files).map(([k, v]) => [k, v.status]));

describe('UVE closure + accounting', () => {
  it('transitive consumer is required, unrelated is unaffected', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = plan(p, ['src/leaf.js']);
    expect(st(pl)).toEqual({ 'tests/a.test.js': 'required', 'tests/b.test.js': 'required', 'tests/c.test.js': 'unaffected', 'tests/d.test.js': 'unaffected' });
    expect(pl.files['tests/b.test.js'].reasons[0]).toContain('tests/b.test.js -> src/top.js -> src/mid.js');
  });
  it('sum of statuses equals the universe', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = plan(p, ['src/other.js']);
    const c = countStatuses(pl.files);
    expect(c.executed + c.cached + c.unaffected + c.required).toBe(pl.universe);
  });
  it('no changes: everything unaffected, still accounted', () => {
    const p = mk(); const pl = plan(p, []);
    expect(pl.counts.unaffected).toBe(4);
  });
  it('assertInvariant throws on a dropped, extra or invalid-status file', () => {
    const u = ['a', 'b'];
    expect(() => assertInvariant(u, { a: { status: 'required' } })).toThrow(/invariant/);
    expect(() => assertInvariant(u, { a: { status: 'required' }, b: { status: 'bogus' } })).toThrow(/invariant/);
    expect(() => assertInvariant(u, { a: { status: 'required' }, b: { status: 'unaffected' }, c: { status: 'required' } })).toThrow(/invariant/);
    expect(assertInvariant(u, { a: { status: 'cached' }, b: { status: 'executed' } }).cached).toBe(1);
  });
  it('a deleted import: the former importer is required (edge gone, the changed importer is the seed)', () => {
    const p = mk(); const idx0 = p.index();
    p.write('src/top.js', 'export const top = 3;\n'); // import of mid.js deleted
    // OLD edges (still list top->mid) with the NEW content hash: a fresh index would drop the edge, the old one keeps it.
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/top.js'], index: { ...idx0, files: p.index().files }, lastEnv: null });
    expect(pl.files['tests/b.test.js'].status).toBe('required');
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
  });
  it('a deleted source file with importers forces everything (index is stale)', () => {
    const p = mk(); const idx = p.index();
    const fs = require('node:fs'); fs.unlinkSync(`${p.root}/src/leaf.js`);
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: idx, lastEnv: null });
    expect(pl.counts.required).toBe(4);
    expect(pl.forcedAll[0]).toMatch(/deleted/);
  });
  it('a changed leaf test only affects itself', () => {
    const p = mk(); p.write('tests/d.test.js', '// edited\n');
    const pl = plan(p, ['tests/d.test.js']);
    expect(st(pl)['tests/d.test.js']).toBe('required');
    expect(pl.counts.unaffected).toBe(3);
  });
  it('re-export chains are followed', () => {
    const p = mk({ ...BASIC, 'src/barrel.js': "export * from './leaf.js';\n", 'tests/e.test.js': "import '../src/barrel.js';\n" });
    p.write('src/leaf.js', 'export const leaf = 9;\n');
    expect(plan(p, ['src/leaf.js']).files['tests/e.test.js'].status).toBe('required');
  });
});

describe('closed inventory + ranker', () => {
  it('a new test file the index has never seen is required', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 5;\n'); const idx = p.index();
    p.write('tests/new.test.js', "import { other } from '../src/other.js';\n");
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['tests/new.test.js', 'src/other.js'], index: idx, lastEnv: null });
    expect(pl.files['tests/new.test.js'].status).toBe('required');
    expect(pl.files['tests/new.test.js'].reasons.join()).toMatch(/not-in-index|test file changed/);
  });
  it('discovered-but-unindexed test is required even with no changes', () => {
    const p = mk(); const idx = p.index();
    p.write('tests/ghost.test.js', 'x\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: [], index: idx, lastEnv: null });
    expect(pl.files['tests/ghost.test.js'].status).toBe('required');
    expect(pl.counts.unaffected).toBe(4);
  });
  it('ranker can only add; removals are ignored and recorded', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = plan(p, ['src/other.js']);
    applyRanker(pl, { add: ['tests/d.test.js', 'tests/nope.test.js'], remove: ['tests/c.test.js'] });
    expect(pl.files['tests/d.test.js'].status).toBe('required');
    expect(pl.files['tests/c.test.js'].status).toBe('required');
    expect(pl.files['tests/nope.test.js']).toBeUndefined();
    expect(pl.ranker.ignoredRemovals).toEqual(['tests/c.test.js']);
    expect(pl.counts.required + pl.counts.unaffected).toBe(4);
  });
});
