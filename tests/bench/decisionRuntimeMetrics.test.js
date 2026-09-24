// TASK-003 — DR-01a metric math unit tests (SPEC §5 FR-004, §8, §10).
// Imports the real module; UNKNOWN-as-string must never coerce into numeric
// aggregates (never 0, NaN, or Infinity).
import { describe, it, expect } from 'vitest';
import {
  computeExternalWakeRate,
  computeQualityScore,
  summarizeRuns,
} from '../../scripts/bench/decision-runtime-metrics.mjs';

describe('computeExternalWakeRate', () => {
  it('returns the ratio for valid inputs', () => {
    expect(computeExternalWakeRate({ externalWakes: 4, eligibleTransitions: 10 })).toBe(0.4);
  });

  it('returns 0 when no external wakes occurred', () => {
    expect(computeExternalWakeRate({ externalWakes: 0, eligibleTransitions: 10 })).toBe(0);
  });

  it('returns UNKNOWN when eligibleTransitions is 0 — never 0/NaN/Infinity', () => {
    const result = computeExternalWakeRate({ externalWakes: 4, eligibleTransitions: 0 });
    expect(result).toBe('UNKNOWN');
    expect(result).not.toBe(0);
    expect(Number.isNaN(result)).toBe(false);
    expect(Number.isFinite(result)).toBe(false);
  });

  it('returns UNKNOWN for non-numeric or absent inputs — never estimated', () => {
    expect(computeExternalWakeRate({ externalWakes: 'x', eligibleTransitions: 10 })).toBe('UNKNOWN');
    expect(computeExternalWakeRate({ externalWakes: 4, eligibleTransitions: 'x' })).toBe('UNKNOWN');
    expect(computeExternalWakeRate({ externalWakes: NaN, eligibleTransitions: 10 })).toBe('UNKNOWN');
    expect(computeExternalWakeRate({})).toBe('UNKNOWN');
    expect(computeExternalWakeRate()).toBe('UNKNOWN');
  });
});

describe('computeQualityScore', () => {
  it('returns score and pass verdict when all eligible requirements satisfied', () => {
    expect(computeQualityScore({ satisfied: 10, eligible: 10, forbiddenFailures: 0 })).toEqual({
      score: 1,
      verdict: 'pass',
    });
  });

  it('fails on forbidden failure even at high score (false completion)', () => {
    expect(computeQualityScore({ satisfied: 9, eligible: 10, forbiddenFailures: 1 })).toEqual({
      score: 0.9,
      verdict: 'fail',
    });
  });

  it('returns UNKNOWN score and fail verdict when eligible is 0', () => {
    const result = computeQualityScore({ satisfied: 0, eligible: 0, forbiddenFailures: 0 });
    expect(result.score).toBe('UNKNOWN');
    expect(result.verdict).toBe('fail');
  });

  it('returns UNKNOWN score for non-numeric inputs — never estimated', () => {
    const result = computeQualityScore({ satisfied: 'x', eligible: 10, forbiddenFailures: 0 });
    expect(result.score).toBe('UNKNOWN');
    expect(result.verdict).toBe('fail');
  });
});

describe('summarizeRuns', () => {
  it('returns n/p50/p95 for a duration list', () => {
    const result = summarizeRuns([10, 20, 30, 40, 50, 60, 70, 80, 90]);
    expect(result).toEqual({ n: 9, p50: 50, p95: 90 });
  });

  it('returns UNKNOWN percentiles for an empty list', () => {
    expect(summarizeRuns([])).toEqual({ n: 0, p50: 'UNKNOWN', p95: 'UNKNOWN' });
  });

  it('drops non-finite entries instead of fabricating numbers', () => {
    const result = summarizeRuns([10, NaN, 30, 'x', Infinity]);
    expect(result).toEqual({ n: 2, p50: 10, p95: 30 });
  });
});
