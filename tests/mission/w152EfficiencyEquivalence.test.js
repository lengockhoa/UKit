// @test-size small
import { describe, expect, it } from 'vitest';
import { compareEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';

const run = (hash, closed, turns, median) => ({ missionId: 'm', turns, workload: hash ? { requirements: 2, hash } : null, completion: { closed, turnsToCompletion: closed ? turns : null }, latency: { samples: 3, medianMs: median } });

describe('w152 like-for-like comparison', () => {
  // V5-10 #457
  it('equal workload and equal acceptance is comparable with no caveats', () => {
    const r = compareEfficiency(run('h1', true, 4, 900), run('h1', true, 3, 700));
    expect(r.comparable).toBe(true);
    expect(r.caveats).toEqual([]);
    expect(r.delta.turns).toBe(-1);
    expect(r.delta.medianLatencyMs).toBe(-200);
  });
  // V5-10 #457
  it('a different workload is flagged and not comparable', () => {
    const r = compareEfficiency(run('h1', true, 4, 900), run('h2', true, 3, 700));
    expect(r).toMatchObject({ comparable: false, caveats: ['workload-differs'] });
  });
  // V5-10 #457
  it('a different observable acceptance (closed vs open) is flagged', () => {
    const r = compareEfficiency(run('h1', true, 4, 900), run('h1', false, 3, 700));
    expect(r).toMatchObject({ comparable: false, caveats: ['acceptance-differs'] });
  });
  it('a final claim audit time effect without a recorded workload is reported as unrecorded, never as equivalent', () => {
    const r = compareEfficiency(run(null, true, 4, 900), run('h1', true, 3, 700));
    expect(r.comparable).toBe(false);
    expect(r.caveats).toEqual(['workload-unrecorded']);
  });
  it('an installed evaluator latency delta is only comparable when both sides ran the same workload', () => {
    expect(compareEfficiency(run('h1', true, 2, 500), run('h1', true, 2, 450)).comparable).toBe(true);
    expect(compareEfficiency(run('h1', true, 2, 500), run('h9', true, 2, 450)).comparable).toBe(false);
  });
});
