// @test-size small
// V5-12: the independent CPU/RAM heavy limits change only WHEN heavy phases start, never gate semantics.
import { describe, it, expect } from 'vitest';
import { runDag, adaptiveHeavyCap } from '../../scripts/release/release-dag.mjs';

const steps = [{ label: 'Doc contracts' }, { label: 'Core test suite 1' }, { label: 'Core test suite 2' }, { label: 'Core test suite 3' }];
const caps = {
  fixedTwo: 2,
  memoryPressure: () => adaptiveHeavyCap({ env: {}, cap: 4, cpus: 10, freeMemMb: 1000, loadavg1: 0 }),
  idle: () => adaptiveHeavyCap({ env: {}, cap: 4, cpus: 10, freeMemMb: 20000, loadavg1: 0 }),
};

for (const [name, heavyCap] of Object.entries(caps)) {
  describe(`gate semantics under heavy cap ${name}`, () => {
    // V5-12 #223 #88
    it('first failure stops scheduling, aborts, lists the unstarted phases as skipped and never passes', async () => {
      const r = await runDag({ steps, cap: 4, heavyCap, pollMs: 1, execute: async (i) => i !== 1 });
      expect(r.failed).toBe(1);
      expect(r.state[1]).toBe('failed');
      expect(r.state.filter((s) => s === 'pending').length).toBe(r.skipped.length);
      expect(r.skipped.length + r.order.length).toBe(steps.length);
    });

    // V5-12 #223 #88
    it('collect-all runs every phase and reports every failure, whatever the cap', async () => {
      const r = await runDag({ steps, cap: 4, heavyCap, pollMs: 1, collectAll: true, execute: async (i) => i === 0 || i === 3 ? i === 0 : false });
      expect(r.failedAll.sort()).toEqual([1, 2, 3]);
      expect(r.skipped).toEqual([]);
      expect(r.order).toHaveLength(4);
    });

    // V5-12 #223
    it('heavy phases still wait for the cheap stage and all pass only when every phase passed', async () => {
      const started = [];
      const r = await runDag({ steps, cap: 4, heavyCap, pollMs: 1, execute: async (i) => { started.push(i); return true; } });
      expect(started[0]).toBe(0);
      expect(r.failed).toBeNull();
      expect(r.state.every((s) => s === 'passed')).toBe(true);
    });
  });
}

describe('RAM pressure serialises heavy phases without changing outcomes', () => {
  // V5-12 #86
  it('with low free RAM at most one heavy phase runs at a time while an idle host overlaps two or more', async () => {
    const peak = async (heavyCap) => {
      let live = 0; let max = 0;
      await runDag({ steps: steps.slice(1), cap: 4, heavyCap, pollMs: 1, execute: async () => { live += 1; max = Math.max(max, live); await new Promise((r) => setTimeout(r, 15)); live -= 1; return true; } });
      return max;
    };
    expect(await peak(caps.memoryPressure)).toBe(1);
    expect(await peak(caps.idle)).toBeGreaterThanOrEqual(2);
  });
});
