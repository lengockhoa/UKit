// @test-size small
import { describe, it, expect } from 'vitest';
import { planBatches, parseFocus, changedStems, addedSinceLastTag, newTestFiles } from '../../scripts/release/core-plan.mjs';
import { HEAVY_FIRST, rankSpec, parsePriorityEnv } from '../../scripts/release/heavy-first.mjs';

const files = [
  'tests/a/one.test.js', 'tests/a/two.test.js', 'tests/a/three.test.js',
  'tests/b/one.test.js', 'tests/b/two.test.js', 'tests/c/one.test.js', 'tests/c/two.test.js', 'tests/d/one.test.js',
];
const timing = (extra = {}) => ({ files: Object.fromEntries(files.map((f, i) => [f, { ms: 1000 * (i + 1), ...(extra[f] ?? {}) }])) });

describe('core plan fail-first', () => {
  it('places a failed file at the front of batch 1 with its area-mates right after', () => {
    const t = timing({ 'tests/c/two.test.js': { failed: true } });
    const r = planBatches(files, 3, { timing: t });
    expect(r.batches[0][0]).toBe('tests/c/two.test.js');
    expect(r.batches[0][1]).toBe('tests/c/one.test.js');
    expect(r.hot).toEqual(['tests/c/two.test.js', 'tests/c/one.test.js']);
  });

  it('pre-places hot files in batch 1 while they fit its fair share, even when other areas fail', () => {
    const t = timing({ 'tests/a/one.test.js': { failed: true }, 'tests/d/one.test.js': { failed: true } });
    const r = planBatches(files, 4, { timing: t });
    for (const f of files.filter((x) => /tests\/(a|d)\//.test(x))) expect(r.batches[0]).toContain(f);
    expect(r.batches[0].slice(0, 3).every((f) => f.startsWith('tests/a/'))).toBe(true); // module contiguous
    expect(r.batches[0][3]).toBe('tests/d/one.test.js');
  });

  it('orders failed module (failed, mate) before the dev tier inside the batch', () => {
    const t = timing({ 'tests/b/two.test.js': { failed: true } });
    const r = planBatches(files, 1, { timing: t, changed: new Set(['tests/d/one.test.js']) });
    expect(r.batches[0].slice(0, 3)).toEqual(['tests/b/two.test.js', 'tests/b/one.test.js', 'tests/d/one.test.js']);
  });

  it('keeps exact coverage: union equals input, no duplicates', () => {
    const t = timing({ 'tests/a/two.test.js': { failed: true } });
    const r = planBatches(files, 3, { timing: t });
    const flat = r.batches.flat();
    expect(flat.length).toBe(files.length);
    expect([...flat].sort()).toEqual([...files].sort());
  });

  it('without failures behaves as before: no hot files, area does not matter', () => {
    const r = planBatches(files, 3, { timing: timing() });
    expect(r.hot).toEqual([]);
    expect(r.batches.flat().length).toBe(files.length);
    expect(r.priorities.every((p) => p.length === 0)).toBe(true);
  });

  it('reports the per-batch priority prefix (failed then area-mates) in planned order', () => {
    const t = timing({ 'tests/c/one.test.js': { failed: true } });
    const r = planBatches(files, 2, { timing: t });
    expect(r.priorities[0]).toEqual(['tests/c/one.test.js', 'tests/c/two.test.js']);
    expect(r.priorities[1]).toEqual([]);
  });

  it('ignores failed flags for files no longer in the list', () => {
    const t = timing(); t.files['tests/gone/x.test.js'] = { ms: 5, failed: true };
    expect(planBatches(files, 2, { timing: t }).hot).toEqual([]);
  });
});

describe('heavy-first sequencer rank', () => {
  const abs = (rel) => `/repo/${rel}`;
  it('ranks priority files first in the given order, then heavy list, then rest', () => {
    const pri = ['tests/x/fail.test.js', 'tests/x/mate.test.js'];
    const heavy = HEAVY_FIRST[0];
    const r = (rel) => rankSpec(abs(rel), pri);
    expect(r(pri[0])).toBeLessThan(r(pri[1]));
    expect(r(pri[1])).toBeLessThan(r(heavy));
    expect(r(heavy)).toBeLessThan(r('tests/other/zzz.test.js'));
  });
  it('without priority matches the historical heavy-first rank', () => {
    expect(rankSpec(abs(HEAVY_FIRST[2]), [])).toBe(2);
    expect(rankSpec(abs('tests/other/zzz.test.js'))).toBe(HEAVY_FIRST.length);
  });
  it('parses the env var defensively', () => {
    expect(parsePriorityEnv('["a","b"]')).toEqual(['a', 'b']);
    expect(parsePriorityEnv(undefined)).toEqual([]);
    expect(parsePriorityEnv('not json')).toEqual([]);
    expect(parsePriorityEnv('{"a":1}')).toEqual([]);
  });
});

describe('core plan focus and dev-area tiers', () => {
  it('parses UKIT_TEST_FOCUS as comma-separated prefixes', () => {
    expect(parseFocus('tests/a, ./tests/b/ ,')).toEqual(['tests/a', 'tests/b/']);
    expect(parseFocus(undefined)).toEqual([]);
  });
  it('focus files run first in batch 1, after failed ones, before area-mates', () => {
    const t = timing({ 'tests/d/one.test.js': { failed: true } });
    const r = planBatches(files, 3, { timing: t, focus: ['tests/b'] });
    expect(r.batches[0][0]).toBe('tests/d/one.test.js');
    expect(r.batches[0].slice(1, 3).sort()).toEqual(['tests/b/one.test.js', 'tests/b/two.test.js']);
  });
  it('a changed source file pulls tests with its stem into the dev tier; area-mates follow', () => {
    const f = ['tests/x/widget.test.js', 'tests/x/other.test.js', 'tests/y/aaa.test.js', 'tests/y/bbb.test.js'];
    const r = planBatches(f, 2, { changed: new Set(['src/foo/widget.js']) });
    expect(changedStems(new Set(['src/foo/widget.js', 'tests/x/a.test.js']))).toEqual(['widget']);
    expect(r.batches[0].slice(0, 2)).toEqual(['tests/x/widget.test.js', 'tests/x/other.test.js']);
    expect(r.hot).toEqual(['tests/x/widget.test.js', 'tests/x/other.test.js']);
  });
  it('keeps coverage exact with focus and dev tiers', () => {
    const r = planBatches(files, 3, { focus: ['tests/a/'], changed: new Set(['tests/c/two.test.js']) });
    expect([...r.batches.flat()].sort()).toEqual([...files].sort());
    expect(r.batches[0][0]).toMatch(/tests\/a\//);
  });
});

describe('core plan new-test tier and module contiguity', () => {
  it('a new test file outranks focus, dev and area tiers (after failed)', () => {
    const f = ['tests/a/x.test.js', 'tests/b/y.test.js', 'tests/c/z.test.js', 'tests/d/w.test.js', 'tests/e/v.test.js'];
    const t = { files: Object.fromEntries(f.map((x) => [x, { ms: 100 }])) };
    t.files['tests/e/v.test.js'].failed = true;
    const r = planBatches(f, 1, { timing: t, added: new Set(['tests/d/w.test.js']), focus: ['tests/b'], changed: new Set(['tests/c/z.test.js']) });
    expect(r.batches[0].slice(0, 4)).toEqual(['tests/e/v.test.js', 'tests/d/w.test.js', 'tests/b/y.test.js', 'tests/c/z.test.js']);
  });
  it('many new files are not all forced into batch 1: overflow is balanced and still runs first in its batch', () => {
    const r = planBatches(files, 4, { timing: timing(), added: new Set(files) });
    expect(r.batches.every((b) => b.length > 0)).toBe(true); // load still spread over all batches
    expect([...r.batches.flat()].sort()).toEqual([...files].sort());
    for (let i = 0; i < r.batches.length; i += 1) expect(r.priorities[i]).toEqual(r.batches[i]); // every new file is hot, in front
  });

  it('a large failed module: the failed file is in batch 1, mates beyond the fair share spill over (critical path bounded)', () => {
    const big = Array.from({ length: 40 }, (_, i) => `tests/hooks/h${String(i).padStart(2, '0')}.test.js`);
    const other = Array.from({ length: 20 }, (_, i) => `tests/z/z${String(i).padStart(2, '0')}.test.js`);
    const all = [...big, ...other];
    const t = { files: Object.fromEntries(all.map((x) => [x, { ms: 1000 }])) };
    t.files['tests/hooks/h39.test.js'].failed = true;
    const r = planBatches(all, 4, { timing: t });
    expect(r.batches[0][0]).toBe('tests/hooks/h39.test.js');
    expect(Math.max(...r.loads)).toBeLessThanOrEqual(Math.ceil(60000 / 4) + 1000); // no batch above fair share + one file
    expect(r.batches.slice(1).some((b) => b[0]?.startsWith('tests/hooks/'))).toBe(true); // overflow mates still run first
    expect([...r.batches.flat()].sort()).toEqual([...all].sort());
  });

  it('a file missing from a non-empty timing history counts as new; empty history does not', () => {
    const f = ['tests/a/x.test.js', 'tests/b/y.test.js'];
    const nonEmpty = { files: { 'tests/a/x.test.js': { ms: 5 } } };
    expect([...newTestFiles('/nonexistent-dir-for-ukit-test', f, nonEmpty)]).toEqual(['tests/b/y.test.js']);
    expect(newTestFiles('/nonexistent-dir-for-ukit-test', f, { files: {} }).size).toBe(0);
    expect(planBatches(f, 2, { timing: nonEmpty, added: new Set(['tests/b/y.test.js']) }).hot).toEqual(['tests/b/y.test.js']);
  });
  it('keeps each hot module contiguous, ordered by best tier', () => {
    const f = ['tests/a/1.test.js', 'tests/a/2.test.js', 'tests/b/1.test.js', 'tests/b/2.test.js', 'tests/z/1.test.js'];
    const t = { files: Object.fromEntries(f.map((x) => [x, { ms: 100 }])) };
    const r = planBatches(f, 1, { timing: t, focus: ['tests/b/2.test.js'], changed: new Set(['tests/a/1.test.js']) });
    expect(r.batches[0]).toEqual(['tests/b/2.test.js', 'tests/b/1.test.js', 'tests/a/1.test.js', 'tests/a/2.test.js', 'tests/z/1.test.js']);
  });
  it('addedSinceLastTag is empty (no throw) outside a git repo', () => {
    expect(addedSinceLastTag('/nonexistent-dir-for-ukit-test').size).toBe(0);
  });
});
