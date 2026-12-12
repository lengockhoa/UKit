// @test-size medium
// V5-04 one, four and eight concurrent workers at the same workload, compared on useful overlap and total time.
import { describe, expect, it } from 'vitest';
import { runLevel, compareLevels } from '../../scripts/bench/parallel-agents.mjs';

const CMD = 'node -e "0"';
const agent = (d, o = {}) => ({ durationMs: d, outcome: 'pass', lockWaitMs: 0, trigger: { command: CMD }, ...o });
const row = (n, wall, durs, o = {}) => ({ n, wallClockMs: wall, failures: 0, agents: durs.map((d) => agent(d, o)) });

describe('V5-04 real one, four and eight worker runs of one workload', () => {
  // V5-04 #422
  it('levels 1, 4 and 8 launch exactly that many concurrent workers of the same command and all pass', async () => {
    const rows = [];
    for (const n of [1, 4, 8]) rows.push(await runLevel(n, CMD, { timeoutMs: 20_000 }));
    expect(rows.map((r) => r.n)).toEqual([1, 4, 8]);
    expect(rows.map((r) => r.agents.length)).toEqual([1, 4, 8]);
    expect(rows.map((r) => r.concurrencyHighWaterMark)).toEqual([1, 4, 8]);
    expect(rows.every((r) => r.failures === 0 && r.timedOut === false)).toBe(true);
    const cmp = compareLevels(rows, { cpuCount: 64 });
    expect(cmp.equivalent).toBe(true);
    expect(cmp.levels.map((l) => l.n)).toEqual([1, 4, 8]);
  });
});

describe('V5-04 comparison of useful overlap and total time', () => {
  // V5-04 #423
  it('overlap is the summed agent time over the wall clock and total time is compared with the first level', () => {
    const cmp = compareLevels([row(1, 100, [100]), row(4, 125, [100, 100, 100, 100]), row(8, 100, Array(8).fill(100))], { cpuCount: 16 });
    expect(cmp.levels[0]).toMatchObject({ overlap: 1, vsFirst: 1, slower: false });
    expect(cmp.levels[1]).toMatchObject({ overlap: 3.2, vsFirst: 1.25, slower: true });
    expect(cmp.levels[2]).toMatchObject({ overlap: 8, vsFirst: 1, slower: false });
  });

  // V5-04 #424
  it('a slower higher level names oversubscription, lock wait overhead and the critical path from recorded fields', () => {
    const slow = { ...row(8, 400, [380, 100, 100, 100, 100, 100, 100, 100]), };
    slow.agents[1].lockWaitMs = 250;
    const cmp = compareLevels([row(1, 100, [100]), slow], { cpuCount: 4 });
    expect(cmp.levels[1].slower).toBe(true);
    expect(cmp.levels[1].reasons).toEqual([
      'cpu-oversubscribed: 8 workers on 4 CPUs',
      'lock-wait-overhead: 250 ms waiting on shared locks',
      'critical-path: slowest agent 380 ms of 400 ms wall clock',
    ]);
  });

  // V5-04 #424
  it('a level that is not slower reports no reasons and an unexplained slowdown says so instead of inventing one', () => {
    const cmp = compareLevels([row(1, 100, [100]), row(4, 100, [100, 100, 100, 100]), row(8, 200, [60, 60, 60, 60, 60, 60, 60, 60])], { cpuCount: 16 });
    expect(cmp.levels[1].reasons).toEqual([]);
    expect(cmp.levels[2].reasons).toEqual(['unexplained: no overhead or critical-path signal in the recorded fields']);
  });

  // V5-04 #425
  it('the comparison is equivalent only when every level ran the same command and every agent passed', () => {
    expect(compareLevels([row(1, 100, [100]), row(4, 100, [100, 100, 100, 100])]).equivalent).toBe(true);
    const otherCmd = row(4, 100, [100, 100, 100, 100]); otherCmd.agents[2].trigger = { command: 'node -e "1"' };
    expect(compareLevels([row(1, 100, [100]), otherCmd]).equivalent).toBe(false);
    const failed = row(4, 100, [100, 100, 100, 100], {}); failed.failures = 1; failed.agents[0].outcome = 'fail';
    expect(compareLevels([row(1, 100, [100]), failed]).equivalent).toBe(false);
  });

  it('agents that recorded no trigger command are never equivalent, with a reason', () => {
    const none = (n, durs) => ({ n, wallClockMs: 100, failures: 0, agents: durs.map((d) => ({ durationMs: d, outcome: 'pass', lockWaitMs: 0 })) });
    const cmp = compareLevels([none(1, [100]), none(4, [100, 100, 100, 100])]);
    expect(cmp.equivalent).toBe(false);
    expect(cmp.notEquivalentReason).toContain('missing-trigger-command');
  });
});
