/**
 * findings.js (TASK-002, SPEC §2 G6-FR04) — evaluator findings validator.
 *
 *   validateEvaluatorFindings(payload) → { findings[], rejected[] }
 *
 * Advisory-only boundary between the optional AI evaluator and the rest
 * of the pipeline: an evaluator's opinion can never be promoted to fact
 * or policy. Every accepted finding is re-shaped by construction to
 *   { claim, evidence_refs, confidence, alternatives?, decision:
 *   'unsupported', applied: false }
 * and frozen — caller-injected `decision`/`applied`/`promoted` fields are
 * never propagated.
 *
 * Evidence gate: a candidate without a non-empty `claim` (non-empty
 * string) or a non-empty `evidence_refs` (all-string array) is moved to
 * `rejected[]` with `{ candidate_index, reason }` — never silently
 * dropped. Out-of-enum confidence coerces to 'unknown'; `alternatives`
 * carries over as advisory hints (strings only). Malformed payloads
 * (non-object, non-array, or a non-array `findings` field) reject the
 * whole payload with `candidate_index: null`.
 *
 * Pure module: no fs, no clock, no model calls; never throws on data.
 */

export const FINDING_CONFIDENCE = Object.freeze([
  'high',
  'medium',
  'low',
  'unknown',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function isStringList(value) {
  return Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString);
}

function candidates(payload) {
  if (Array.isArray(payload)) return payload;
  if (isPlainObject(payload) && Array.isArray(payload.findings)) {
    return payload.findings;
  }
  return null;
}

/**
 * Validate evaluator-returned findings. `payload` may be either
 * `{ findings: [...] }` or a bare findings array — both accept the same
 * candidate shape.
 */
export function validateEvaluatorFindings(payload) {
  const list = candidates(payload);
  if (list === null) {
    return {
      findings: [],
      rejected: [{ candidate_index: null, reason: 'malformed-payload' }],
    };
  }

  const findings = [];
  const rejected = [];

  for (let i = 0; i < list.length; i += 1) {
    const candidate = isPlainObject(list[i]) ? list[i] : {};
    if (!isNonEmptyString(candidate.claim)) {
      rejected.push({ candidate_index: i, reason: 'missing-claim' });
      continue;
    }
    if (!isStringList(candidate.evidence_refs)) {
      rejected.push({ candidate_index: i, reason: 'missing-evidence-refs' });
      continue;
    }

    const finding = {
      claim: candidate.claim,
      evidence_refs: [...candidate.evidence_refs],
      confidence: FINDING_CONFIDENCE.includes(candidate.confidence)
        ? candidate.confidence
        : 'unknown',
    };
    if (Array.isArray(candidate.alternatives)) {
      const alternatives = candidate.alternatives.filter(isNonEmptyString);
      if (alternatives.length > 0) finding.alternatives = alternatives;
    }
    // Advisory-only by construction: evaluator decision/applied fields
    // are never read; the output shape is fixed.
    finding.decision = 'unsupported';
    finding.applied = false;
    findings.push(Object.freeze(finding));
  }

  return { findings, rejected };
}
