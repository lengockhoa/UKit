// @test-size small
import { describe, it, expect } from 'vitest';
import { delegationTiming, delayBreakdown, overheadBreakdown, criticalPath, workSplit } from '../../scripts/bench/delegation-trace.mjs';

const T = (id, kind, startMs, endMs, extra = {}) => ({ id, kind, startMs, endMs, ...extra });
const trace = [
  T('q', 'queue', 1000, 1400),
  T('p', 'provider', 1400, 5400, { deps: ['q'] }),
  T('x', 'execution', 5400, 7400, { deps: ['p'], output: true }),
  T('r', 'review', 7400, 8400, { deps: ['x'] }),
  T('i', 'integration', 8400, 9000, { deps: ['r'], verified: true }),
  T('side', 'execution', 1400, 2000, { deps: ['q'], outcome: 'abandoned' }),
  T('dup', 'execution', 5400, 6000, { outcome: 'duplicate' }),
];

describe('V5-12 delegation trace', () => {
  // V5-12 #47
  it('timing starts at the earliest delegation span and ends at the verified deliverable, not at the last process exit', () => {
    const t = delegationTiming(trace);
    expect(t).toMatchObject({ startMs: 1000, verifiedAtMs: 9000, totalMs: 8000, status: 'verified' });
    const open = delegationTiming(trace.map((s) => ({ ...s, verified: false })));
    expect(open).toMatchObject({ verifiedAtMs: null, totalMs: null, status: 'unverified' });
  });

  // V5-12 #64
  it('records time to first useful output separately from time to final verification', () => {
    const t = delegationTiming(trace);
    expect(t.firstUsefulOutputMs).toBe(6400);
    expect(t.totalMs).toBe(8000);
    expect(t.firstUsefulOutputMs).toBeLessThan(t.totalMs);
    // an abandoned output never counts as the first useful one
    const t2 = delegationTiming([T('a', 'execution', 0, 100, { output: true, outcome: 'abandoned' }), T('b', 'execution', 100, 900, { output: true, verified: true })]);
    expect(t2.firstUsefulOutputMs).toBe(900);
  });

  // V5-12 #65
  it('separates queue, provider, review, integration and execution delay', () => {
    const d = delayBreakdown(trace);
    expect(d.queue).toBe(400);
    expect(d.provider).toBe(4000);
    expect(d.review).toBe(1000);
    expect(d.integration).toBe(600);
    expect(d.execution).toBe(2600); // union: side 600 + x 2000 (dup lies inside x and is not double counted)
  });

  // V5-12 #102
  it('records collection, fixture setup, process creation, execution and completion overhead separately', () => {
    const o = overheadBreakdown([
      T('c', 'collection', 0, 300), T('f', 'fixture-setup', 300, 800), T('s', 'process-creation', 800, 850),
      T('e', 'execution', 850, 3850), T('d', 'completion', 3850, 3900),
    ]);
    expect(o).toEqual({ collection: 300, 'fixture-setup': 500, 'process-creation': 50, execution: 3000, completion: 50 });
  });

  // V5-12 #66 #61
  it('identifies the dependency chain that controls the longest path from the span graph', () => {
    const cp = criticalPath(trace);
    expect(cp.path).toEqual(['q', 'p', 'x', 'r', 'i']);
    expect(cp.totalMs).toBe(400 + 4000 + 2000 + 1000 + 600);
    // a short branch does not displace the long one; a heavier branch does
    const heavier = criticalPath([...trace, T('long', 'execution', 1400, 21400, { deps: ['q'] })]);
    expect(heavier.path).toEqual(['q', 'long']);
  });

  // V5-12 #66
  it('rejects dependency cycles, unknown dependencies and duplicate ids instead of guessing a path', () => {
    expect(() => criticalPath([T('a', 'queue', 0, 1, { deps: ['b'] }), T('b', 'queue', 0, 1, { deps: ['a'] })])).toThrow(/cycle/);
    expect(() => criticalPath([T('a', 'queue', 0, 1, { deps: ['zz'] })])).toThrow(/unknown span/);
    expect(() => criticalPath([T('a', 'queue', 0, 1), T('a', 'queue', 0, 1)])).toThrow(/duplicate span id/);
    expect(() => criticalPath([T('a', 'nap', 0, 1)])).toThrow(/unknown span kind/);
  });

  // V5-12 #67
  it('quantifies duplicate and abandoned work independently from useful progress', () => {
    const w = workSplit(trace);
    expect(w).toMatchObject({ duplicateMs: 600, duplicateCount: 1, abandonedMs: 600, abandonedCount: 1, usefulCount: 5 });
    expect(w.usefulMs).toBe(400 + 4000 + 2000 + 1000 + 600);
  });
});
