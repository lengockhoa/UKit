import { describe, it, expect } from 'vitest';
import { rank, reverseDepths, decayedFailures } from '../../template_project/.claude/ukit/index/uve-rank.mjs';
import { buildDataset, parseImports, reachesAny } from '../../scripts/bench/uve-rank-eval.mjs';
import { selectTests } from '../../scripts/bench/uve-scale.mjs';

const imports = { items: [
  { from: 't/a.test.js', to: 'src/a.js' }, { from: 't/b.test.js', to: 'src/b.js' },
  { from: 'src/b.js', to: 'src/a.js' }, { from: 't/c.test.js', to: 'src/c.js' },
] };
const files = ['t/c.test.js', 't/b.test.js', 't/a.test.js', 't/d.test.js'];
const NOW = 10 * 86400000;

describe('uve-rank', () => {
  it('returns exactly the input set', () => {
    const { order } = rank(files, { changed: ['src/a.js'], imports, now: NOW });
    expect([...order].sort()).toEqual([...files].sort());
  });
  it.each(['combined', 'dep', 'hist', 'short'])('mode %s never changes the required set', (mode) => {
    const { order } = rank(files, { mode, changed: ['src/a.js'], imports, now: NOW, failures: { 't/d.test.js': [NOW] } });
    expect(new Set(order)).toEqual(new Set(files));
    expect(order.length).toBe(files.length);
  });
  it('same set for empty ctx and empty input', () => {
    expect(rank(files).order.length).toBe(4);
    expect(rank([]).order).toEqual([]);
  });
  it('ranks nearer dependents first', () => {
    const { order, explain } = rank(files, { changed: ['src/a.js'], imports, now: NOW, mode: 'dep' });
    expect(order.slice(0, 2)).toEqual(['t/a.test.js', 't/b.test.js']);
    expect(explain['t/a.test.js'].depth).toBe(1);
    expect(explain['t/b.test.js'].depth).toBe(2);
  });
  it('is deterministic regardless of input order', () => {
    const ctx = { changed: ['src/a.js'], imports, now: NOW };
    const a = rank(files, ctx).order; const b = rank([...files].reverse(), ctx).order;
    expect(a).toEqual(b);
  });
  it('breaks ties by shorter duration', () => {
    const history = { files: { 't/c.test.js': { ms: 500 }, 't/d.test.js': { ms: 50 } } };
    const { order } = rank(['t/c.test.js', 't/d.test.js'], { history, now: NOW, mode: 'dep' });
    expect(order).toEqual(['t/d.test.js', 't/c.test.js']);
  });
  it('recent failures outrank old ones, decay halves per half-life', () => {
    expect(decayedFailures([NOW], NOW, 30)).toBeCloseTo(1);
    expect(decayedFailures([NOW - 30 * 86400000], NOW, 30)).toBeCloseTo(0.5);
    const failures = { 't/c.test.js': [NOW - 1000], 't/d.test.js': [0] };
    const { order } = rank(['t/d.test.js', 't/c.test.js'], { failures, now: NOW, mode: 'hist' });
    expect(order[0]).toBe('t/c.test.js');
  });
  it('explains each file', () => {
    const { explain } = rank(files, { changed: ['src/a.js'], imports, now: NOW });
    for (const f of files) expect(explain[f]).toHaveProperty('score');
    expect(explain['t/d.test.js'].depth).toBeNull();
  });
  it('reverseDepths BFS', () => {
    const d = reverseDepths(imports, ['src/a.js']);
    expect(d.get('src/a.js')).toBe(0);
    expect(d.get('src/b.js')).toBe(1);
    expect(d.get('t/b.test.js')).toBe(2);
  });
  it('dedupes duplicate inputs without losing members', () => {
    expect(rank(['t/a.test.js', 't/a.test.js'], {}).order).toEqual(['t/a.test.js']);
  });
});

describe('eval dataset builder', () => {
  const commits = [
    { sha: 'c1', ts: 1, isFix: true, changed: [] }, { sha: 'c2', ts: 2, isFix: false, changed: [] },
    { sha: 'c3', ts: 3, isFix: true, changed: [] }, { sha: 'c4', ts: 4, isFix: true, changed: [] },
  ];
  const label = (c) => ({ c1: ['x.test.js'], c3: ['y.test.js'], c4: ['x.test.js'] })[c.sha];
  it('has no future leakage', () => {
    const ds = buildDataset(commits, label);
    const by = Object.fromEntries(ds.map((d) => [d.sha, d]));
    expect(by.c1.failuresBefore).toEqual({});
    expect(by.c3.failuresBefore).toEqual({ 'x.test.js': [1] });
    expect(by.c4.failuresBefore).toEqual({ 'x.test.js': [1], 'y.test.js': [3] });
    for (const d of ds) for (const ts of Object.values(d.failuresBefore).flat()) expect(ts).toBeLessThan(d.ts);
  });
  it('does not alias later mutations into earlier rows', () => {
    const ds = buildDataset(commits, label);
    expect(ds[0].failuresBefore).toEqual({});
  });
  it('skips fixes with no relevant tests', () => {
    expect(buildDataset(commits, () => []).length).toBe(0);
  });
  it('parseImports resolves relative specs only', () => {
    const has = (p) => p === 'src/b.js';
    expect(parseImports('src/a.js', "import x from './b.js'; import y from 'node:fs';", has)).toEqual(['src/b.js']);
  });
  it('reachesAny follows transitive imports', () => {
    expect(reachesAny(imports, 't/b.test.js', new Set(['src/a.js']))).toBe(true);
    expect(reachesAny(imports, 't/c.test.js', new Set(['src/a.js']))).toBe(false);
  });
});

describe('scale selection', () => {
  it('reverse closure selects only dependent tests', () => {
    expect(selectTests(imports, ['src/a.js'])).toEqual([]); // no tests/ prefix in fixture
    const imp = { items: [{ from: 'tests/x.test.js', to: 'src/m.js' }, { from: 'src/m.js', to: 'src/u.js' }, { from: 'tests/y.test.js', to: 'src/z.js' }] };
    expect(selectTests(imp, ['src/u.js'])).toEqual(['tests/x.test.js']);
    expect(selectTests(imp, [])).toEqual([]);
  });
});
