// @test-size small
import { describe, it, expect } from 'vitest';
import { adaptiveHeavyCap, createOwnLoadTracker, runDag, OWN_LOAD_PER_HEAVY, OWN_LOAD_PER_CHEAP } from '../../scripts/release/release-dag.mjs';

const base = { env: {}, cap: 4, cpus: 10, freeMemMb: 20000 };
const heavySteps = (n) => Array.from({ length: n }, (_, i) => ({ label: `Core test suite ${i}` }));

describe('own-load tracker (loadavg lags: the discount must decay like it)', () => {
  it('equals the instant own load while phases run and decays smoothly after they end', () => {
    let t = 0;
    const tr = createOwnLoadTracker({ now: () => t });
    tr.set(2, 1);
    expect(tr.value()).toBe(0); // no time elapsed yet: previous (idle) average
    t = 600_000; // 10 min of steady state converges to the instant load
    expect(tr.value()).toBeCloseTo(2 * OWN_LOAD_PER_HEAVY + OWN_LOAD_PER_CHEAP, 3);
    tr.set(0, 0); // everything finished
    expect(tr.value()).toBeCloseTo(2 * OWN_LOAD_PER_HEAVY + OWN_LOAD_PER_CHEAP, 3);
    t += 60_000; // one time constant later: ~37% remains, never an instant drop to 0
    const v = tr.value();
    expect(v).toBeGreaterThan(2);
    expect(v).toBeLessThan(3);
  });
  it('adaptiveHeavyCap prefers ownLoad over the instantaneous count, and stays strict on real external load', () => {
    // lagging loadavg 9 after our phases ended: instantaneous count 0 would step down to 1
    expect(adaptiveHeavyCap({ ...base, loadavg1: 9.5, runningHeavy: 0 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 9.5, runningHeavy: 0, ownLoad: 6 })).toBe(3);
    // genuine external load is still throttled even with a big own share
    expect(adaptiveHeavyCap({ ...base, loadavg1: 20, ownLoad: 6 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 9, ownLoad: 6, freeMemMb: 1000 })).toBe(1);
  });
  it('runDag hands the decaying own load to heavyCap right after the cheap stage finishes', async () => {
    let t = 0;
    const steps = [{ label: 'Skill audit a' }, { label: 'Core test suite b' }];
    const seen = [];
    await runDag({ steps, cap: 4, now: () => t, edges: [[], [0]], heavyCap: ({ ownLoad }) => { seen.push(ownLoad); return 3; }, execute: async (i) => { t += i === 0 ? 120_000 : 1; return true; } });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toBeGreaterThan(0); // the cheap phase's load is still discounted, not reset to 0
  });
});

describe('admission is re-evaluated on phase finish', () => {
  it('drains every phase with a huge poll interval: each finish triggers the next start (no timer wait)', async () => {
    const steps = heavySteps(4);
    const order = [];
    const start = Date.now();
    const r = await runDag({ steps, edges: steps.map(() => []), cap: 4, pollMs: 3_600_000, heavyCap: ({ runningHeavy }) => (runningHeavy >= 1 ? 1 : 2), execute: async (i) => { order.push(i); return true; } });
    expect(r.state.every((s) => s === 'passed')).toBe(true);
    expect(r.skipped).toEqual([]);
    expect(order.sort()).toEqual([0, 1, 2, 3]);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
