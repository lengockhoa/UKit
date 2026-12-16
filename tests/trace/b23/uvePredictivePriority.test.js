// @test-size small
// UVE-P2 L035: prediction-based prioritisation. The real plan (buildPlan) orders the required tests nearest-dependents
// first (predicted likelihood of catching the change), selectExecution/selectTestsViaUve report that order, and the
// order is reorder-only: statuses, counts, required set and evidence are identical whatever the order. rank() history
// and combined modes raise recently failing tests without changing the set. 7 cases.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import * as uve from '../../../template_project/.claude/ukit/index/uve.mjs';
import { rank } from '../../../template_project/.claude/ukit/index/uve-rank.mjs';
import { selectTestsViaUve } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';
import { makeProject, universeOf, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
// Alphabetical order (a first) is the OPPOSITE of the predicted order: z imports the change directly, a only through 2 hops.
const FILES = {
  'src/leaf.js': 'export const leaf = 1;\n',
  'src/mid.js': "import { leaf } from './leaf.js';\nexport const mid = leaf + 1;\n",
  'tests/a.test.js': "import { mid } from '../src/mid.js';\n",
  'tests/m.test.js': "import { mid } from '../src/mid.js';\nimport { leaf } from '../src/leaf.js';\n",
  'tests/z.test.js': "import { leaf } from '../src/leaf.js';\n",
  'tests/q.test.js': '// unrelated\n',
};
const build = () => {
  const p = makeProject(FILES); projects.push(p);
  const universe = universeOf(p.root);
  const plan = uve.buildPlan({ root: p.root, universe, changed: ['src/leaf.js'], index: p.index(), impact: nativeProvesAll(universe), lastEnv: null });
  return { p, universe, plan };
};

describe('UVE-P2 L035 prediction-based prioritisation', () => {
  it('predictive priority: the real plan orders required tests by dependency distance, not alphabetically', () => {
    const { plan } = build();
    expect(plan.order.slice(0, 2).sort()).toEqual(['tests/m.test.js', 'tests/z.test.js']); // depth 1 first
    expect(plan.order[2]).toBe('tests/a.test.js'); // two hops away goes last although it sorts first alphabetically
    expect(plan.order).not.toEqual([...plan.order].sort());
  });

  it('predictive priority: the ordering is reorder-only, the verification categories and counts do not depend on it', () => {
    const { plan } = build();
    const required = Object.keys(plan.files).filter((f) => plan.files[f].status === 'required').sort();
    expect([...plan.order].sort()).toEqual(required);
    expect(plan.counts).toMatchObject({ required: 3, cached: 0, executed: 0, unaffected: 1 });
    expect(plan.files['tests/q.test.js'].status).toBe('unaffected');
    const scrambled = structuredClone(plan); scrambled.order = [...plan.order].reverse();
    expect(scrambled.counts).toEqual(plan.counts);
    expect(uve.renderPlan(scrambled).split('\n').slice(0, 6)).toEqual(uve.renderPlan(plan).split('\n').slice(0, 6));
    for (const v of Object.values(plan.files)) expect(uve.STATUSES).toContain(v.status); // no "predicted" category exists
  });

  it('predictive priority: ordering alone creates no verification evidence and no executed or cached test', () => {
    const { p, plan } = build();
    expect(fs.existsSync(uve.evidenceDir(p.root))).toBe(false);
    expect(Object.values(plan.files).some((v) => v.status === 'executed' || v.status === 'cached')).toBe(false);
  });

  it('predictive priority: selectExecution reports the predicted order and the executed SET is the same for any order', () => {
    const { plan } = build();
    const closed = uve.selectExecution(plan, { open: false, reason: 'closed' });
    expect(closed.execute.slice(0, 3)).toEqual(plan.order); // required first, in predicted order
    expect(closed.execute).toContain('tests/q.test.js'); // closed gate still runs the proven-unaffected one
    const shuffled = structuredClone(plan); shuffled.order = [...plan.order].reverse();
    expect([...uve.selectExecution(shuffled, { open: false, reason: 'closed' }).execute].sort()).toEqual([...closed.execute].sort());
    const open = uve.selectExecution(plan, { open: true, reason: 'open' });
    expect(open.execute).toEqual(plan.order);
    expect(open.skipped).toEqual(['tests/q.test.js']); // prioritisation did not turn into skipping
  });

  it('predictive priority: the verification-plan consumer receives the predicted order (nearest dependents first)', async () => {
    const { plan } = build();
    const r = await selectTestsViaUve({ rootDir: '.', changed: ['src/leaf.js'], uvePlan: plan });
    expect(r.ok).toBe(true);
    expect(r.tests.slice(0, 2).sort()).toEqual(['tests/m.test.js', 'tests/z.test.js']);
    expect(r.tests[2]).toBe('tests/a.test.js');
    expect(r.tests).not.toContain('tests/q.test.js');
    expect(r.authority).toBe(plan.authority);
  });

  it('predictive priority: recent failure history raises a test inside rank() without changing the set', () => {
    const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js'];
    const now = Date.UTC(2026, 0, 1);
    const ctx = { changed: ['src/x.js'], imports: { items: [] }, failures: { 'tests/c.test.js': [now - 3600e3, now - 7200e3], 'tests/b.test.js': [now - 400 * 86400e3] }, now };
    for (const mode of ['hist', 'combined']) {
      const r = rank(files, { ...ctx, mode });
      expect(r.order).toEqual(['tests/c.test.js', 'tests/b.test.js', 'tests/a.test.js']);
      expect([...r.order].sort()).toEqual(files);
      expect(r.explain['tests/c.test.js'].hist).toBeGreaterThan(r.explain['tests/b.test.js'].hist);
    }
    expect(rank(files, { ...ctx, mode: 'dep' }).order).toEqual(files); // history ignored in dep mode
  });

  it('predictive priority: without history dependency distance decides, and ties break by duration', () => {
    const now = 1e12;
    const ctx = { changed: ['src/x.js'], imports: { items: [{ from: 'tests/near.test.js', to: 'src/x.js' }, { from: 'tests/far.test.js', to: 'tests/near.test.js' }] }, now };
    expect(rank(['tests/far.test.js', 'tests/near.test.js'], ctx).order[0]).toBe('tests/near.test.js');
    expect(rank(['tests/far.test.js', 'tests/near.test.js'], { ...ctx, failures: { 'tests/far.test.js': [now - 1000] } }).order[0]).toBe('tests/far.test.js'); // recent failure outweighs one extra hop
    const tie = rank(['tests/slow.test.js', 'tests/fast.test.js'], { changed: [], imports: { items: [] }, now, history: { files: { 'tests/slow.test.js': { ms: 900 }, 'tests/fast.test.js': { ms: 10 } } } });
    expect(tie.order).toEqual(['tests/fast.test.js', 'tests/slow.test.js']);
  });
});
