// Unit tests for the soak growth detector and plan generator (pure; no native engine, no processes).
import './_env.js';
import { describe, expect, it } from 'vitest';
import { analyzeCheckpoints, detectGrowth, linearRegression } from '../../scripts/codemode/growth.mjs';
import { KINDS, buildPlan } from '../../scripts/codemode/soak.mjs';

const series = (values, step = 100) => values.map((value, i) => ({ runs: (i + 1) * step, value }));

describe('soak growth detector', () => {
  it('fits an exact line', () => {
    const { slope, intercept } = linearRegression([{ x: 0, y: 1 }, { x: 10, y: 21 }, { x: 20, y: 41 }]);
    expect(slope).toBeCloseTo(2, 10);
    expect(intercept).toBeCloseTo(1, 10);
  });

  it('accepts a flat series and a noisy one inside the allowance', () => {
    expect(detectGrowth(series([100, 100, 100, 100, 100, 100, 100, 100]), { absoluteFloor: 5 }).ok).toBe(true);
    expect(detectGrowth(series([100, 103, 99, 104, 101, 102, 100, 103]), { absoluteFloor: 10 }).ok).toBe(true);
  });

  it('flags steady linear growth past the allowance', () => {
    const r = detectGrowth(series([100, 120, 140, 160, 180, 200, 220, 240]), { absoluteFloor: 10, relativeFloor: 0.1 });
    expect(r.ok).toBe(false);
    expect(r.evaluated).toBe(true);
    expect(r.slopePerRun).toBeGreaterThan(0);
    expect(r.projected).toBeGreaterThan(r.allowed);
  });

  it('ignores warmup ramp-up followed by a plateau', () => {
    expect(detectGrowth(series([10, 60, 100, 101, 100, 101, 100, 101]), { absoluteFloor: 5, warmupFraction: 0.375 }).ok).toBe(true);
  });

  it('does not evaluate too few points after warmup', () => {
    const r = detectGrowth(series([1, 50, 999]), { absoluteFloor: 0 });
    expect(r).toMatchObject({ ok: true, evaluated: false, reason: 'not-enough-points' });
  });

  it('analyzeCheckpoints: a zero-floor counter growing fails, null metrics are skipped', () => {
    const cps = Array.from({ length: 8 }, (_, i) => ({ runs: (i + 1) * 100, slotFiles: i, childProcesses: 0, openFds: null, rssBytes: 1e8 }));
    const a = analyzeCheckpoints(cps);
    expect(a.ok).toBe(false);
    expect(a.metrics.slotFiles.ok).toBe(false);
    expect(a.metrics.childProcesses.ok).toBe(true);
    expect(a.metrics.openFds).toEqual({ skipped: true, reason: 'not-measured' });
    expect(a.metrics.tempFiles.skipped).toBe(true);
  });

  it('buildPlan is deterministic per seed and covers every failure kind at scale', () => {
    expect(buildPlan(200, 7)).toEqual(buildPlan(200, 7));
    expect(buildPlan(200, 7)).not.toEqual(buildPlan(200, 8));
    const kinds = new Set(buildPlan(500, 1).map((p) => p.kind));
    expect([...kinds].sort()).toEqual(Object.keys(KINDS).sort());
  });
});
