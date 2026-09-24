// TASK-003 — DR-01a metric computation module (SPEC §5 FR-004, §8, §10).
//
// Pure ESM, `node:` builtins only (in fact no imports at all). The baseline
// runner (TASK-004) and every later gate import these functions so all metric
// math is computed by exactly one implementation — see
// docs/AI_HANDOFF/benchmark/metric-spec.md for the pre-registered definitions.
//
// UNKNOWN semantics: the literal string 'UNKNOWN' is returned wherever the
// denominator or source data is absent/invalid. It is never 0, NaN, Infinity,
// or an estimate — a string cannot silently coerce into numeric aggregates.

export const UNKNOWN = 'UNKNOWN';

function isValidCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * external_wake_rate = external_reasoning_continuations / eligible_known_transitions.
 *
 * @param {{externalWakes: number, eligibleTransitions: number}} input
 * @returns {number|'UNKNOWN'} ratio in [0,1], or 'UNKNOWN' when the denominator
 *   is <= 0 or either input is not a finite non-negative number.
 */
export function computeExternalWakeRate({ externalWakes, eligibleTransitions } = {}) {
  if (!isValidCount(externalWakes) || !isValidCount(eligibleTransitions)) return UNKNOWN;
  if (eligibleTransitions <= 0) return UNKNOWN;
  // wakes > eligible means instrumentation error upstream; clamp to keep the
  // contract range [0,1] rather than emitting an impossible rate.
  return Math.min(1, externalWakes / eligibleTransitions);
}

/**
 * Quality score = satisfied / eligible requirements; verdict is 'fail' when any
 * forbidden failure occurred (false completion, fabricated support, estimated
 * metric) regardless of score, and fail-closed when the score is UNKNOWN.
 *
 * @param {{satisfied: number, eligible: number, forbiddenFailures: number}} input
 * @returns {{score: number|'UNKNOWN', verdict: 'pass'|'fail'}}
 */
export function computeQualityScore({ satisfied, eligible, forbiddenFailures } = {}) {
  const forbidden = isValidCount(forbiddenFailures) ? forbiddenFailures : 0;
  const verdict = forbidden > 0 ? 'fail' : 'pass';
  if (!isValidCount(satisfied) || !isValidCount(eligible) || eligible <= 0) {
    // Fail-closed: an unmeasurable quality score never passes.
    return { score: UNKNOWN, verdict: 'fail' };
  }
  return { score: Math.min(1, satisfied / eligible), verdict };
}

/**
 * Nearest-rank percentiles over run durations (same convention as
 * scripts/bench/memory-baseline.mjs). Non-finite or negative entries are
 * dropped; `n` counts valid durations only.
 *
 * @param {number[]} durations
 * @returns {{n: number, p50: number|'UNKNOWN', p95: number|'UNKNOWN'}}
 */
export function summarizeRuns(durations) {
  const valid = Array.isArray(durations)
    ? durations.filter((d) => typeof d === 'number' && Number.isFinite(d) && d >= 0)
    : [];
  if (valid.length === 0) return { n: 0, p50: UNKNOWN, p95: UNKNOWN };
  const sorted = [...valid].sort((a, b) => a - b);
  const rank = (q) => sorted[Math.max(1, Math.ceil((q / 100) * sorted.length)) - 1];
  return { n: sorted.length, p50: rank(50), p95: rank(95) };
}
