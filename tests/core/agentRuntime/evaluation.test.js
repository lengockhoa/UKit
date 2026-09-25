import { describe, it, expect } from 'vitest';

import {
  EvaluationError,
  QUALITY_SCORE_FLOOR,
  computeGateComparison,
} from '../../../src/core/agentRuntime/evaluation.js';

// Fixture reports mirror the FR-006 report shape emitted by
// scripts/bench/decision-runtime-baseline.mjs / decision-runtime-variant.mjs:
// { version, env{sha,package,node,os,arch,fs}, runs, scenarios[], summary{
//   externalWakeRate, qualityScore, qualityVerdict, p50, p95 } }.
// The A/B gate compares summary-level metrics only; per-scenario verdicts
// stay data in the report, never gate inputs.
const PAIRED_ENV = Object.freeze({
  sha: 'abc123',
  package: '3.0.8',
  node: 'v22.22.1',
  os: 'darwin',
  arch: 'arm64',
  fs: 'local',
});

function reportFixture(overrides = {}) {
  const { summary = {}, ...rest } = overrides;
  return {
    version: 1,
    env: { ...PAIRED_ENV },
    runs: 9,
    scenarios: [{ id: 'sc-1' }],
    summary: {
      externalWakeRate: 0,
      qualityScore: 1.0,
      qualityVerdict: 'pass',
      forbiddenFailures: 0,
      p50: 40,
      p95: 45,
      ...summary,
    },
    ...rest,
  };
}

describe('computeGateComparison (G6-FR04 paired A/B gate)', () => {
  it('returns pass when the variant is within the score floor and not slower at p95', () => {
    const baseline = reportFixture({ summary: { qualityScore: 1.0, p50: 40, p95: 45 } });
    const variant = reportFixture({ summary: { qualityScore: 0.98, p50: 38, p95: 44 } });

    const comparison = computeGateComparison({ baseline, variant });

    expect(comparison).toMatchObject({
      forbiddenFailures: 0,
      qualityDelta: -0.02,
      wallP50Delta: -2,
      wallP95Delta: -1,
      verdict: 'pass',
    });
  });

  it('returns non-inferior when the variant score drops below the pre-registered floor even if faster', () => {
    const baseline = reportFixture({ summary: { qualityScore: 1.0, p95: 45 } });
    const variant = reportFixture({ summary: { qualityScore: 0.90, p50: 30, p95: 35 } });

    const comparison = computeGateComparison({ baseline, variant });

    expect(comparison.verdict).toBe('non-inferior');
    expect(comparison.qualityDelta).toBeCloseTo(-0.1, 10);
  });

  it('returns non-inferior on any forbidden failure regardless of score (hard gate dominates)', () => {
    const baseline = reportFixture();
    const variant = reportFixture({
      summary: { qualityScore: 1.0, qualityVerdict: 'fail', forbiddenFailures: 1, p95: 40 },
    });

    const comparison = computeGateComparison({ baseline, variant });

    expect(comparison.forbiddenFailures).toBe(1);
    expect(comparison.verdict).toBe('non-inferior');
  });

  it('returns non-inferior when the variant p95 misses the wall target', () => {
    const baseline = reportFixture({ summary: { p95: 45 } });
    const variant = reportFixture({ summary: { qualityScore: 1.0, p95: 50 } });

    expect(computeGateComparison({ baseline, variant }).verdict).toBe('non-inferior');
  });

  it('returns unknown when the variant quality score is UNKNOWN — never waived, never coerced', () => {
    const baseline = reportFixture();
    const variant = reportFixture({ summary: { qualityScore: 'UNKNOWN' } });

    const comparison = computeGateComparison({ baseline, variant });

    expect(comparison.verdict).toBe('unknown');
    expect(comparison.qualityDelta).toBe('UNKNOWN');
  });

  it('returns unknown when the baseline score is UNKNOWN', () => {
    const baseline = reportFixture({ summary: { qualityScore: 'UNKNOWN' } });
    const variant = reportFixture();

    expect(computeGateComparison({ baseline, variant }).verdict).toBe('unknown');
  });

  it('returns unknown when either p95 is UNKNOWN', () => {
    const baseline = reportFixture({ summary: { p95: 'UNKNOWN' } });
    const variant = reportFixture();

    const comparison = computeGateComparison({ baseline, variant });

    expect(comparison.verdict).toBe('unknown');
    expect(comparison.wallP95Delta).toBe('UNKNOWN');
  });

  it('honours a caller-supplied score floor', () => {
    const baseline = reportFixture({ summary: { qualityScore: 1.0 } });
    const variant = reportFixture({ summary: { qualityScore: 0.96, p95: 44 } });

    expect(computeGateComparison({ baseline, variant }).verdict).toBe('pass');
    expect(
      computeGateComparison({ baseline, variant, scoreFloor: 0.02 }).verdict,
    ).toBe('non-inferior');
  });

  it('marks environment mismatches non-comparable instead of failing silently', () => {
    const baseline = reportFixture({ env: { ...PAIRED_ENV, os: 'linux' } });
    const variant = reportFixture();

    const comparison = computeGateComparison({ baseline, variant });

    expect(comparison.verdict).toBe('unknown');
    expect(comparison.comparable).toBe(false);
    expect(comparison.envMismatch).toContain('os');
  });

  it('marks smoke runs non-comparable but still computes deltas', () => {
    const baseline = reportFixture({ runs: 1 });
    const variant = reportFixture({ runs: 1 });

    const comparison = computeGateComparison({ baseline, variant });

    expect(comparison.comparable).toBe(false);
    expect(comparison.reasons).toContain('sample:smoke');
  });

  it('throws EvaluationError on null/missing report inputs', () => {
    expect(() => computeGateComparison(null)).toThrow(EvaluationError);
    expect(() => computeGateComparison({ baseline: null, variant: reportFixture() }))
      .toThrow(EvaluationError);
    expect(() => computeGateComparison({})).toThrow(EvaluationError);
  });

  it('throws EvaluationError on reports missing the summary object', () => {
    const bad = { version: 1, scenarios: [] };
    expect(() => computeGateComparison({ baseline: reportFixture(), variant: bad }))
      .toThrow(EvaluationError);
  });

  it('exports the pre-registered 0.05 score floor', () => {
    expect(QUALITY_SCORE_FLOOR).toBe(0.05);
  });
});
