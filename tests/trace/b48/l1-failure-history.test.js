// A failure that no known relation explains is a relation in itself: the next change of the same file runs that test again.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyFailureHistory, hiddenFailures, rememberFailedWith } from '../../../template_project/.claude/ukit/index/uve-coverage.mjs';
import { selectTestsViaUve } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';
import { A, O, passed as start, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const H = 'tests/hidden.test.js'; const V = 'src/v.js';
const HIDDEN = "import { it, expect } from 'vitest';\nimport { read } from '../src/hidden.js';\nit('sees the value', () => { const file = ['v', 'js'].join('.'); expect(read('src/' + file)).not.toContain('= 2'); });\n";
const SOURCE = "import { readFileSync } from 'node:fs';\nexport const read = (f) => readFileSync(f, 'utf8');\n";
const value = (n) => ({ [V]: `export const v = ${n};\n` });

describe('relations that only a failure showed', () => {
  it('UVE:583 a test that failed without any link to the change is run again when the same file changes, and only then', async () => {
    const p = await start({ [A]: t("import { v } from '../src/v.js';", 'v'), 'src/hidden.js': SOURCE, [H]: HIDDEN }, undefined, open); const history = () => JSON.parse(fs.readFileSync(path.join(p.storage, 'history.json'), 'utf8')).files;
    expect((await p.status(value(2))).plan.files[H].status).toBe('unaffected'); // nothing in the sources shows the relation
    const failed = (await p.json(['run', '--changed'])).body; expect([failed.verdict, failed.counts.failed]).toEqual(['FAIL', 1]);
    expect(Object.keys(history()[H].failedWith)).toEqual([V]); for (const f of [A, O]) expect(history()[f].failedWith).toBeUndefined();
    await p.edit(value(1)); await p.pass();

    const again = (await p.status(value(3))).plan; const e = again.files[H];
    expect(e.status).toBe('required'); expect(e.reasons[0]).toBe(`failure history: ${H} failed before when ${V} changed, though nothing links them (was unaffected)`);
    expect(e.links).toEqual([{ from: H, to: V, source: 'failure history', confidence: 'heuristic' }]); expect(again.order).toContain(H); expect(again.failureHistory).toEqual({ promoted: [H] });
    expect(again.counts.required).toBe(Object.values(again.files).filter((x) => x.status === 'required').length); expect(again.files[O].status).toBe('unaffected');
    const planned = await selectTestsViaUve({ rootDir: p.root, changed: [V] }); expect(planned.tests).toContain(H); expect(planned.plan.files[H].reasons.join()).toContain('failure history: '); // the verification plan of the agent uses it too

    const other = (await p.status({ ...value(1), 'src/aside.js': 'export const aside = 2;\n' })).plan; expect([other.files[H].status, other.failureHistory]).toEqual(['unaffected', { promoted: [] }]);
  }, 240_000);
});

describe('what a failure does not show', () => {
  const plan = (o = {}) => ({ changed: ['src/x.js'], files: { a: { status: 'unaffected', reasons: [] }, b: { status: 'required', reasons: ['r'], links: [{ from: 'b', to: 'src/x.js' }] } }, ...o });
  const good = { files: { a: { msRuns: [5] }, b: { msRuns: [5] } } };
  it('UVE:583 a linked, new, edited or already failing test, a forced run and a wide change add no relation', () => {
    expect(hiddenFailures(plan(), ['a', 'b'], good)).toEqual({ a: ['src/x.js'] });
    expect(hiddenFailures(plan(), ['a'], { files: {} })).toEqual({}); expect(hiddenFailures(plan(), ['a'], { files: { a: { msRuns: [5], failed: true } } })).toEqual({});
    expect(hiddenFailures(plan({ changed: ['a', 'src/x.js'] }), ['a'], good)).toEqual({}); expect(hiddenFailures(plan({ forcedAll: ['x'] }), ['a'], good)).toEqual({});
    const many = (n) => Array.from({ length: n }, (_, i) => `src/${i}.js`); expect(Object.keys(hiddenFailures(plan({ changed: many(20) }), ['a'], good))).toEqual(['a']); expect(hiddenFailures(plan({ changed: many(21) }), ['a'], good)).toEqual({});
    expect(hiddenFailures(null, ['a'], good)).toEqual({});
  });

  it('UVE:583 the newest twenty files are remembered, and a required test stays required', () => {
    const old = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`src/${i}.js`, `2026-01-${String(i + 1).padStart(2, '0')}`]));
    const kept = rememberFailedWith(old, ['src/new.js', 'src/0.js'], '2026-02-01'); expect(Object.keys(kept)).toHaveLength(20); expect([kept['src/new.js'], kept['src/0.js'], kept['src/1.js']]).toEqual(['2026-02-01', '2026-02-01', undefined]);
    const p = applyFailureHistory({ ...plan(), order: ['b'] }, { files: { b: { failedWith: { 'src/x.js': 'd' } }, gone: { failedWith: { 'src/x.js': 'd' } } } });
    expect([p.files.b.status, p.files.a.status, p.order, p.failureHistory.promoted]).toEqual(['required', 'unaffected', ['b'], []]); expect(p.files.b.reasons[1]).toMatch(/^failure history/);
  });
});
