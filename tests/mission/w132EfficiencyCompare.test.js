// @test-size small
import { describe, expect, it } from 'vitest';
import { compareEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';

const run = (id, turns, closed, total) => ({ missionId: id, turns, completion: { closed, turnsToCompletion: closed ? turns : null }, latency: { samples: 1, medianMs: total, maxMs: total, totalMs: total }, duplicates: { dispatches: 0, verifications: 0 } });

describe('w132 time/resource comparison equivalence', () => {
  // V5-01 #389
  it('marks a time delta comparable only for the same workload and flags a differing one', () => {
    const same = compareEfficiency(run('M-a', 4, true, 900), run('M-b', 4, true, 300));
    expect(same.delta.totalLatencyMs).toBe(-600);
    expect(same.comparable).toBe(true);
    const diff = compareEfficiency(run('M-a', 4, true, 900), run('M-b', 2, true, 300));
    expect(diff.comparable).toBe(false);
    expect(diff.caveats).toEqual(['workload-differs']);
  });
  // V5-01 #412
  it('does not present a verification-packet effect as comparable when one run has no recorded workload', () => {
    const r = compareEfficiency(run('M-a', 4, true, 900), { missionId: 'M-b' });
    expect(r.comparable).toBe(false);
    expect(r.caveats).toContain('workload-unrecorded');
    expect(r.delta.totalLatencyMs).toBeNull();
  });
  // V5-01 #435
  it('flags end-to-end closure comparisons where only one side reached closure', () => {
    const r = compareEfficiency(run('M-a', 4, true, 900), run('M-b', 4, false, 100));
    expect(r.caveats).toEqual(['acceptance-differs']);
    expect(r.comparable).toBe(false);
  });
  // V5-01 #457
  it('requires equivalent workload and observable acceptance together for baseline vs candidate', () => {
    const both = compareEfficiency(run('M-a', 3, false, 10), run('M-b', 5, true, 10));
    expect(both.caveats).toEqual(['workload-differs', 'acceptance-differs']);
    expect(compareEfficiency(run('M-a', 3, true, 10), run('M-b', 3, true, 10)).caveats).toEqual([]);
  });
});
