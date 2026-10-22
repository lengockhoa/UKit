import { describe, it, expect } from 'vitest';
import { simulate } from './schedulingHarness.js';

// Logic/scheduling model only (abstract ticks). NOT a benchmark of real OMP / Claude Code throughput.
const code = (id, dur, files, deps = []) => ({ id, kind: 'code', dur, files, deps });
const review = (id, of, dur, deps = []) => ({ id, kind: 'review', dur, deps: [of, ...deps], files: [], accepts: of });
const startOf = (r, id) => r.order.find((o) => o.id === id).start;

// Two long + two short independent coding tasks; with cap 2 a barrier idles a slot behind the long task.
const MIXED = [code('A', 10, ['a']), code('B', 2, ['b']), code('C', 2, ['c']), code('D', 2, ['d'])];

describe('scheduling model (logic only, not a host benchmark)', () => {
  it('rolling dispatch fills a freed slot immediately; barrier waits for the whole batch', () => {
    const rolling = simulate(MIXED, { cap: 2, policy: 'rolling' });
    const barrier = simulate(MIXED, { cap: 2, policy: 'barrier' });
    expect(startOf(rolling, 'C')).toBe(2);
    expect(startOf(barrier, 'C')).toBe(10);
    expect(rolling.makespan).toBeLessThan(barrier.makespan);
    expect(barrier.idleSlotTicksWithRunnable).toBeGreaterThan(rolling.idleSlotTicksWithRunnable);
  });
  it('the active worker count never exceeds the cap (main is outside the cap), for every cap and policy', () => {
    for (const cap of [1, 2, 4]) for (const policy of ['barrier', 'rolling']) {
      expect(simulate(MIXED, { cap, policy }).maxActive).toBeLessThanOrEqual(cap);
    }
  });
  it('a dependent task waits for ACCEPTANCE (review verdict), not just for the code to exist', () => {
    const tasks = [code('A', 3, ['a']), review('RA', 'A', 4), code('B', 1, ['b'], ['A'])];
    const r = simulate(tasks, { cap: 4, policy: 'rolling' });
    expect(startOf(r, 'RA')).toBe(3);
    expect(startOf(r, 'B')).toBe(7); // after RA finished, never at tick 3 when only A's code existed
  });
  it('tasks sharing a file never overlap even with free slots', () => {
    const r = simulate([code('A', 5, ['shared']), code('B', 5, ['shared']), code('C', 5, ['c'])], { cap: 4, policy: 'rolling' });
    expect(startOf(r, 'B')).toBeGreaterThanOrEqual(5);
    expect(startOf(r, 'C')).toBe(0);
  });
  it('the integration gate starts only after every coding task is accepted', () => {
    const tasks = [code('A', 2, ['a']), review('RA', 'A', 1), code('B', 6, ['b']), review('RB', 'B', 1),
      { id: 'INT', kind: 'test', dur: 2, deps: [], files: [], gate: 'integration' }];
    const r = simulate(tasks, { cap: 4, policy: 'rolling' });
    expect(startOf(r, 'INT')).toBe(7);
  });
  it('raising the cap cannot help a fully serial dependency chain (ceiling is the graph, not the cap)', () => {
    const chain = [code('A', 2, ['a']), review('RA', 'A', 1), code('B', 2, ['b'], ['A']), review('RB', 'B', 1)];
    expect(simulate(chain, { cap: 2, policy: 'rolling' }).makespan).toBe(simulate(chain, { cap: 4, policy: 'rolling' }).makespan);
  });
  it('a dependency cycle is reported as a deadlock instead of hanging', () => {
    expect(() => simulate([code('A', 1, ['a'], ['B']), code('B', 1, ['b'], ['A'])], { cap: 2, policy: 'rolling' })).toThrow(/deadlock/);
  });
  it('is deterministic', () => {
    expect(simulate(MIXED, { cap: 2, policy: 'rolling' })).toEqual(simulate(MIXED, { cap: 2, policy: 'rolling' }));
  });
});
