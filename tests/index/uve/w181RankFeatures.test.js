// @test-size small
// Batch 9 (UVE ranker): pure reorder-only ranking features. 9 cases, no fs.
import { describe, it, expect } from 'vitest';
import { rank, reverseDepths, decayedFailures } from '../../../template_project/.claude/ukit/index/uve-rank.mjs';

const DAY = 86400000;
const imports = { items: [{ from: 't/near.test.js', to: 'src/x.js' }, { from: 'src/mid.js', to: 'src/x.js' }, { from: 't/far.test.js', to: 'src/mid.js' }] };
const files = ['t/far.test.js', 't/near.test.js', 't/none.test.js'];

describe('ranker features (w181)', () => {
  it('dependency distance is a feature: nearer dependents rank first, unreachable last', () => {
    const r = rank(files, { changed: ['src/x.js'], imports });
    expect(r.order).toEqual(['t/near.test.js', 't/far.test.js', 't/none.test.js']);
    expect(r.explain['t/near.test.js'].depth).toBe(1); expect(r.explain['t/far.test.js'].depth).toBe(2); expect(r.explain['t/none.test.js'].depth).toBeNull();
    expect(reverseDepths(imports, ['src/x.js']).get('t/far.test.js')).toBe(2);
  });
  it('historical failure frequency raises rank', () => {
    const now = 100 * DAY;
    const few = rank(['a.test.js', 'b.test.js'], { now, failures: { 'b.test.js': [now - DAY] }, mode: 'hist' }).order;
    expect(few[0]).toBe('b.test.js');
    const many = rank(['a.test.js', 'b.test.js', 'c.test.js'], { now, failures: { 'a.test.js': [now - DAY], 'b.test.js': [now - DAY, now - 2 * DAY, now - 3 * DAY] }, mode: 'hist' }).order;
    expect(many).toEqual(['b.test.js', 'a.test.js', 'c.test.js']);
  });
  it('recent failures outweigh old ones (decay) and the decayed score is bounded', () => {
    const now = 400 * DAY;
    expect(decayedFailures([now - DAY], now)).toBeGreaterThan(decayedFailures([now - 300 * DAY], now));
    const r = rank(['old.test.js', 'new.test.js'], { now, failures: { 'old.test.js': [now - 300 * DAY], 'new.test.js': [now - DAY] }, mode: 'hist' });
    expect(r.order[0]).toBe('new.test.js');
    expect(r.explain['new.test.js'].hist).toBeLessThan(1);
  });
  it('duration is a separate tiebreak feature: equal scores run the faster test first', () => {
    const r = rank(['slow.test.js', 'fast.test.js'], { history: { files: { 'slow.test.js': { ms: 900 }, 'fast.test.js': { ms: 5 } } } });
    expect(r.order).toEqual(['fast.test.js', 'slow.test.js']);
    expect(r.explain['fast.test.js'].ms).toBe(5); expect(r.explain['fast.test.js'].score).toBe(r.explain['slow.test.js'].score);
  });
  it('reorder only: output is exactly the input set, duplicates collapsed, nothing dropped for low score', () => {
    const input = ['z.test.js', 'a.test.js', 'm.test.js', 'a.test.js'];
    const r = rank(input, { changed: ['a.test.js'], imports: { items: [] } });
    expect([...r.order].sort()).toEqual(['a.test.js', 'm.test.js', 'z.test.js']);
    expect(r.order[0]).toBe('a.test.js');
  });
  it('a zero-score test stays in the output (low predicted value is not exclusion)', () => {
    const r = rank(['x.test.js', 'y.test.js'], { mode: 'short' });
    expect(r.order).toHaveLength(2); expect(r.explain['x.test.js'].score).toBe(0);
  });
  it('insufficient history falls back to a transparent deterministic order with an explain record per file', () => {
    const a = rank(['c.test.js', 'a.test.js', 'b.test.js'], {});
    const b = rank(['b.test.js', 'c.test.js', 'a.test.js'], {});
    expect(a.order).toEqual(['a.test.js', 'b.test.js', 'c.test.js']);
    expect(b.order).toEqual(a.order);
    for (const f of a.order) expect(a.explain[f]).toEqual({ score: 0, depth: null, dep: 0, hist: 0, ms: null, startMs: null });
  });
  it('ranking is stateless: repeating with the same inputs gives the same order and explain (nothing is retrained or persisted)', () => {
    const ctx = { changed: ['src/x.js'], imports, failures: { 't/far.test.js': [1000] }, now: 2000 };
    const r1 = rank(files, ctx); const r2 = rank(files, ctx);
    expect(r2).toEqual(r1);
  });
  it('maxDepth bounds the dependency walk', () => {
    const chain = { items: [{ from: 'b', to: 'a' }, { from: 'c', to: 'b' }, { from: 'd', to: 'c' }] };
    expect(reverseDepths(chain, ['a'], 2).has('d')).toBe(false);
    expect(reverseDepths(chain, ['a'], 3).get('d')).toBe(3);
  });
});
