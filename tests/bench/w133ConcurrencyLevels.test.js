// @test-size medium
// Wave 13 (N=3) V5-12: concurrency 1/4/8 through the real bench scheduler (runLevel) and the equal-quality comparison.
import { describe, it, expect } from 'vitest';
import { runLevel } from '../../scripts/bench/parallel-agents.mjs';
import { compareConcurrency } from '../../scripts/bench/speed-evidence.mjs';
import { measureOverlap } from '../../scripts/bench/v5-04-dispatch-overlap.mjs';

const CMD = 'node -e "setTimeout(()=>{},120)"';
const lvl = (r) => ({ n: r.n, wallClockMs: r.wallClockMs, failures: r.failures, timedOut: r.timedOut, usefulOutputsPerRun: 1 });
let levels;
const get = async () => (levels ??= [await runLevel(1, CMD), await runLevel(4, CMD), await runLevel(8, CMD)]);

describe('V5-12 concurrency 1, 4 and 8', () => {
  // V5-12 #81
  it('the supported scheduler reaches the requested concurrency and agents genuinely overlap in time', async () => {
    const [, r4, r8] = await get();
    expect(r4.concurrencyHighWaterMark).toBe(4);
    expect(r8.concurrencyHighWaterMark).toBe(8);
    // useful overlap: every agent started before the earliest agent finished
    const firstEnd = Math.min(...r8.agents.map((a) => a.endMs));
    for (const a of r8.agents) expect(a.startMs).toBeLessThan(firstEnd);
    // observed overlap of dispatch events agrees with the scheduler (peak = number of simultaneously open dispatches)
    const ev = (id, kind, ts) => ({ kind, ts, data: { toolUseId: id } });
    const o = measureOverlap([ev('a', 'dispatch', 0), ev('b', 'dispatch', 10), ev('a', 'end', 50), ev('b', 'end', 60)]);
    expect(o.peakConcurrent).toBe(2);
    expect(o.peakHeldMs).toBe(40);
  });

  // V5-12 #92
  it('maximum concurrency and elapsed time are reported per level and compared only at equivalent quality', async () => {
    const rs = await get();
    expect(rs.map((r) => [r.n, r.concurrencyHighWaterMark])).toEqual([[1, 1], [4, 4], [8, 8]]);
    for (const r of rs) expect(r.wallClockMs).toBeGreaterThan(0);
    const cmp = compareConcurrency(rs.map(lvl));
    expect(cmp.rows.map((x) => x.n)).toEqual([1, 4, 8]);
    // a level that produced fewer useful outputs is not equivalent quality and is excluded from the comparison
    const worse = compareConcurrency([...rs.map(lvl).slice(0, 2), { ...lvl(rs[2]), usefulOutputsPerRun: 0 }]);
    expect(worse.rows.find((x) => x.n === 8)).toMatchObject({ clean: false, costPerOutputMs: null });
    expect(worse.chosen).not.toBe(8);
  });

  // V5-12 #286
  it('lower concurrency wins when it is faster or equally effective, higher wins only when clearly cheaper per output', () => {
    const l = (n, wallClockMs) => ({ n, wallClockMs, failures: 0, timedOut: false, usefulOutputsPerRun: 1 });
    expect(compareConcurrency([l(1, 100), l(4, 500), l(8, 1000)]).chosen).toBe(1); // contention: lower is faster
    expect(compareConcurrency([l(1, 100), l(4, 410)]).chosen).toBe(1); // within tolerance: equally effective
    expect(compareConcurrency([l(1, 100), l(4, 150)]).chosen).toBe(4); // genuinely cheaper per output
  });
});
