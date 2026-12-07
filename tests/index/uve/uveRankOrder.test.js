import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan, selectExecution } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
describe('required ordering by dependency distance', () => {
  it('nearest dependent first; same set; selection.execute follows plan.order', () => {
    const p = makeProject({ ...BASIC, 'tests/aa.test.js': "import { top } from '../src/top.js';\n", 'tests/zz.test.js': "import { leaf } from '../src/leaf.js';\n" }); projects.push(p);
    p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null });
    const req = Object.keys(pl.files).filter((f) => pl.files[f].status === 'required').sort();
    expect([...pl.order].sort()).toEqual(req);
    const pos = (f) => pl.order.indexOf(f);
    expect(pos('tests/a.test.js')).toBeLessThan(pos('tests/b.test.js'));
    expect(pos('tests/zz.test.js')).toBeLessThan(pos('tests/aa.test.js'));
    const sel = selectExecution(pl, { open: true, reason: 't' });
    expect(sel.execute).toEqual(pl.order);
  });
  it('closed gate: required first (ranked) then the would-skip set; nothing dropped', () => {
    const p = makeProject(BASIC); projects.push(p); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null });
    const sel = selectExecution(pl, { open: false, reason: 't' });
    expect(sel.execute.length).toBe(4); expect(new Set(sel.execute).size).toBe(4);
  });
});
