// src/core/agentRuntime/evaluation.js
// G6 paired A/B evaluation gate (SPEC §2 G6-FR04/06, §4 GateComparison, §5).
//
// computeGateComparison({baseline, variant, scoreFloor?}) → GateComparison:
//   { forbiddenFailures, qualityDelta, wallP50Delta, wallP95Delta,
//     verdict, comparable, envMismatch, reasons }  (frozen)
//
// Verdict naming is spec-frozen (SPEC §4) and intentionally inverted relative
// to intuition: 'non-inferior' means the variant FAILED the pre-registered
// non-inferiority contract — i.e. it is *not* non-inferior. Verdict order
// implements SPEC §5 exactly:
//   1. forbiddenFailures > 0 in any compared run  → 'non-inferior' (hard gate)
//   2. quality score UNKNOWN / env mismatch / smoke sample → 'unknown'
//      (never waived, never coerced into a number)
//   3. variant.score < baseline.score - scoreFloor → 'non-inferior'
//   4. variant p95 > baseline p95                 → 'non-inferior' (wall target)
//   5. otherwise                                  → 'pass'
// p50 is reported, never gated (SPEC §5).
//
// Pure module: no I/O, no config reads. Malformed/absent report inputs throw
// a typed EvaluationError — a fabricated 'pass' is impossible by construction.

import { UNKNOWN } from '../../../scripts/bench/decision-runtime-metrics.mjs';

// Pre-registered non-inferiority score floor (metric-spec §6, SPEC §5).
// Frozen before any variant existed; callers may narrow it, never widen it.
export const QUALITY_SCORE_FLOOR = 0.05;

// Sample that makes a comparison valid (metric-spec §3): 9 runs per scenario.
// Below this the run is a smoke/dev loop and is non-comparable.
export const COMPARABLE_RUNS = 9;

const ENV_FIELDS = Object.freeze(['sha', 'package', 'node', 'os', 'arch', 'fs']);

export class EvaluationError extends Error {
  constructor(message, code = 'evaluation_error') {
    super(message);
    this.name = 'EvaluationError';
    this.code = code;
  }
}

function isObj(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

function isNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isCount(v) {
  return isNumber(v) && v >= 0;
}

/** Require an FR-006-shaped report; throw EvaluationError otherwise. */
function requireReport(report, label) {
  if (!isObj(report)) {
    throw new EvaluationError(`${label} report missing or not an object`, 'report_malformed');
  }
  if (!isObj(report.summary)) {
    throw new EvaluationError(`${label} report missing summary`, 'report_malformed');
  }
  return report;
}

function compareEnv(baselineEnv, variantEnv) {
  const mismatched = [];
  for (const field of ENV_FIELDS) {
    const a = baselineEnv?.[field];
    const b = variantEnv?.[field];
    if (a == null || b == null) continue; // absent field: recorded elsewhere, not compared
    if (a !== b) mismatched.push(field);
  }
  return mismatched;
}

function delta(variantValue, baselineValue) {
  if (!isNumber(variantValue) || !isNumber(baselineValue)) return UNKNOWN;
  // Round to 1e-6 so reports carry exact deltas, not float residue.
  return Math.round((variantValue - baselineValue) * 1e6) / 1e6;
}

/**
 * Compute the pre-registered G6 GateComparison between a baseline report and
 * a variant report (both FR-006 shape with `summary.forbiddenFailures`).
 *
 * @param {{baseline: object, variant: object, scoreFloor?: number}} input
 * @returns {object} frozen GateComparison
 */
export function computeGateComparison(input = {}) {
  if (!isObj(input)) {
    throw new EvaluationError('comparison input missing or not an object', 'input_malformed');
  }
  const { baseline, variant } = input;
  const scoreFloor = isNumber(input.scoreFloor) && input.scoreFloor >= 0
    ? input.scoreFloor
    : QUALITY_SCORE_FLOOR;

  const b = requireReport(baseline, 'baseline');
  const v = requireReport(variant, 'variant');

  const bs = b.summary;
  const vs = v.summary;
  const reasons = [];

  // Absent = 0; a PRESENT but malformed count (string, NaN, negative, bool) is
  // unverifiable and must hard-fail rather than silently pass the gate.
  const forbiddenFailures = isCount(vs.forbiddenFailures)
    ? vs.forbiddenFailures
    : (vs.forbiddenFailures === undefined ? 0 : 1);
  const qualityDelta = delta(vs.qualityScore, bs.qualityScore);
  const wallP50Delta = delta(vs.p50, bs.p50);
  const wallP95Delta = delta(vs.p95, bs.p95);

  // Comparability is recorded separately from the verdict: a smoke run or an
  // environment drift yields valid deltas that must never promote a stage.
  const envMismatch = compareEnv(b.env, v.env);
  let comparable = true;
  if (envMismatch.length > 0) {
    comparable = false;
    reasons.push(`env:${envMismatch.join(',')}`);
  }
  const baselineRuns = isCount(b.runs) ? b.runs : 0;
  const variantRuns = isCount(v.runs) ? v.runs : 0;
  if (baselineRuns < COMPARABLE_RUNS || variantRuns < COMPARABLE_RUNS) {
    comparable = false;
    reasons.push('sample:smoke');
  }

  // 1. Hard gate: any forbidden failure → non-inferior, no margin applies.
  if (forbiddenFailures > 0) {
    reasons.push('gate:forbidden-failure');
    return freezeResult({ forbiddenFailures, qualityDelta, wallP50Delta, wallP95Delta, verdict: 'non-inferior', comparable, envMismatch, reasons });
  }

  // 2. UNKNOWN quality on either side cannot establish non-inferiority —
  //    never waived (metric-spec §6); non-comparable env/sample → unknown.
  if (qualityDelta === UNKNOWN || !comparable) {
    if (qualityDelta === UNKNOWN) reasons.push('gate:quality-unknown');
    return freezeResult({ forbiddenFailures, qualityDelta, wallP50Delta, wallP95Delta, verdict: 'unknown', comparable, envMismatch, reasons });
  }

  // 3. Soft quality floor: variant must stay within scoreFloor of baseline.
  if (vs.qualityScore < bs.qualityScore - scoreFloor - Number.EPSILON) {
    reasons.push('gate:score-floor');
    return freezeResult({ forbiddenFailures, qualityDelta, wallP50Delta, wallP95Delta, verdict: 'non-inferior', comparable, envMismatch, reasons });
  }

  // 4. Wall/resource target: variant p95 ≤ baseline p95. An UNKNOWN wall
  //    target cannot establish a pass → unknown.
  if (wallP95Delta === UNKNOWN) {
    reasons.push('gate:wall-unknown');
    return freezeResult({ forbiddenFailures, qualityDelta, wallP50Delta, wallP95Delta, verdict: 'unknown', comparable, envMismatch, reasons });
  }
  if (wallP95Delta > 0) {
    reasons.push('gate:wall-p95');
    return freezeResult({ forbiddenFailures, qualityDelta, wallP50Delta, wallP95Delta, verdict: 'non-inferior', comparable, envMismatch, reasons });
  }

  // 5. Within every pre-registered bound → pass.
  reasons.push('gate:pass');
  return freezeResult({ forbiddenFailures, qualityDelta, wallP50Delta, wallP95Delta, verdict: 'pass', comparable, envMismatch, reasons });
}

function freezeResult(result) {
  return Object.freeze(result);
}
