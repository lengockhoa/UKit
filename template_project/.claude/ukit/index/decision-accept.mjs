// decision-accept.mjs — pure accept-path policy for typed decisions (v4 M3 S3).
// Shipped source of truth; src/decision/accept.js re-exports it (no duplicate algorithm).
// No imports, no I/O. Shadow stays the default: nothing is applied unless the owner sets
// decisionPlane.accept.enabled === true on top of a 'canary'/'default' decision-plane stage (shadow = receipts only).
//
// decideAcceptance never throws and never applies on doubt: every non-applied outcome
// carries a typed reason and the deterministic value stays in force.

export const ACCEPT_RECEIPT_VERSION = 1;
export const DEFAULT_ACCEPT_THRESHOLD = 0.8;
export const ACCEPT_DECISION_KEYS = Object.freeze(['route.intent-kind.v1']);
export const ACCEPT_FALLBACK_REASONS = Object.freeze([
  'accept-disabled', 'unavailable', 'not-accepted', 'no-answer', 'invalid-answer',
  'off-candidate', 'no-confidence', 'low-confidence', 'guard-blocked', 'no-baseline',
  'equivalent-options', 'uncalibrated',
]);
// Applied-outcome reasons (receipt.reason on applied:true): a clear recommendation carries null.
export const ACCEPT_APPLIED_REASONS = Object.freeze(['saved-preference']);
export const DEFAULT_EQUIVALENCE_MARGIN = 0.05;

// V5-03/14 apply policy. Mirrors the registry metadata (src/decision/registry.js `applyClass` /
// `ownerPreference`): 'apply' = recommendation is safe and reversible, applied the same turn the
// answer is available; anything touching publish/auth/data-loss/destructive stays 'advisory'.
export const APPLY_CLASS_APPLY = 'apply';
export const APPLY_CLASS_ADVISORY = 'advisory';
// Keys whose near-tied top candidates are an owner preference call (registry `ownerPreference`).
export const OWNER_PREFERENCE_KEYS = Object.freeze(['route.intent-kind.v1']);

/**
 * Equivalence rule: for an owner-preference decision whose top two candidate scores sit within
 * `margin`, the options are genuinely equivalent, so the owner picks (Recommended first) instead
 * of an auto-apply. Returns null when not applicable.
 * @returns {{recommended:string, options:string[], margin:number}|null}
 */
export function detectEquivalence({ probabilities, candidates = [], margin = DEFAULT_EQUIVALENCE_MARGIN, excluded = [] } = {}) {
  if (!probabilities || typeof probabilities !== 'object') return null;
  // V5-14: options that are unavailable or inferior under the actual constraints never take part in the comparison.
  const out = new Set(Array.isArray(excluded) ? excluded : []);
  const scored = candidates
    .filter((c) => !out.has(c) && Number.isFinite(probabilities[c]))
    .map((c) => ({ c, p: probabilities[c] }))
    .sort((a, b) => b.p - a.p);
  if (scored.length < 2) return null;
  const m = Number.isFinite(margin) && margin >= 0 ? margin : DEFAULT_EQUIVALENCE_MARGIN;
  if (scored[0].p - scored[1].p > m) return null;
  const tied = scored.filter((s) => scored[0].p - s.p <= m).map((s) => s.c);
  // `difference` = the material difference the owner is asked to settle: the score gap and each tied option's score.
  return { recommended: tied[0], options: tied, margin: m, difference: { gap: Number((scored[0].p - scored[tied.length - 1].p).toFixed(4)), scores: Object.fromEntries(tied.map((c) => [c, probabilities[c]])) } };
}

export function resolveAcceptPolicy(config = null, planeStage = 'off') {
  const raw = config?.decisionPlane?.accept;
  const t = raw?.confidenceThreshold;
  return {
    enabled: (planeStage === 'canary' || planeStage === 'default') && config?.decisionPlane?.enabled !== false && raw?.enabled === true,
    threshold: Number.isFinite(t) && t > 0 && t <= 1 ? t : DEFAULT_ACCEPT_THRESHOLD,
    keys: ACCEPT_DECISION_KEYS,
    equivalenceMargin: Number.isFinite(raw?.equivalenceMargin) && raw.equivalenceMargin >= 0 && raw.equivalenceMargin < 0.5
      ? raw.equivalenceMargin : DEFAULT_EQUIVALENCE_MARGIN,
    // V5-14 saved owner preferences ({decisionKey: value}); used only to settle a genuine tie.
    preferences: raw?.preferences && typeof raw.preferences === 'object' && !Array.isArray(raw.preferences)
      ? Object.fromEntries(Object.entries(raw.preferences).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && v)) : {},
  };
}

function receiptOf({ decisionKey, applied, reason, previousValue, appliedValue, confidence, threshold, result, choice = null, eligibility = null }) {
  return {
    receiptVersion: ACCEPT_RECEIPT_VERSION,
    decisionKey,
    applied,
    reason,
    previousValue: previousValue ?? null,
    appliedValue: applied ? appliedValue : (previousValue ?? null),
    confidence: Number.isFinite(confidence) ? confidence : null,
    threshold,
    contractVersion: typeof result?.contractVersion === 'string' ? result.contractVersion : 'UNKNOWN',
    observedModel: typeof result?.observedModel === 'string' ? result.observedModel : 'UNKNOWN',
    ...(choice ? { choice } : {}),
    // V5-03 #267: an applied receipt names the winning source and the checks that made it eligible.
    ...(eligibility ? { eligibility } : {}),
  };
}

/**
 * @param {{decisionKey:string, deterministicValue:string|null, candidates:string[], result:object|null,
 *          policy:{enabled:boolean,threshold:number,equivalenceMargin?:number}, guard?:(value:string)=>boolean,
 *          ownerPreference?:boolean}} args
 * guard returns true when the accepted value is allowed (e.g. does not contradict a deterministic floor).
 * @returns {{applied:boolean, value:string|null, reason:string|null, receipt:object}}
 */
export function decideAcceptance({ decisionKey, deterministicValue, candidates = [], result = null, policy, guard = null, ownerPreference = undefined, excluded = [] } = {}) {
  const threshold = policy?.threshold ?? DEFAULT_ACCEPT_THRESHOLD;
  const base = { decisionKey, previousValue: deterministicValue ?? null, threshold, result };
  const fallback = (reason, confidence = null, choice = null) => ({
    applied: false,
    value: deterministicValue ?? null,
    reason,
    ...(choice ? { choice } : {}),
    receipt: receiptOf({ ...base, applied: false, reason, confidence, choice }),
  });
  if (!policy?.enabled) return fallback('accept-disabled');
  if (typeof deterministicValue !== 'string' || !deterministicValue) return fallback('no-baseline');
  if (!result || typeof result !== 'object') return fallback('unavailable');
  if (result.status !== 'accepted') {
    return fallback(result.status === 'unavailable' || result.status === 'timeout' ? 'unavailable' : 'not-accepted');
  }
  const answer = (Array.isArray(result.answers) ? result.answers : []).find((a) => a?.decisionKey === decisionKey);
  if (!answer) return fallback('no-answer');
  if (answer.validationStatus !== 'valid' || typeof answer.value !== 'string') return fallback('invalid-answer');
  if (!candidates.includes(answer.value) || (Array.isArray(excluded) && excluded.includes(answer.value))) return fallback('off-candidate');
  // UNIC_DECISION_SPEC §7/§11: output marked 'uncalibrated' (e.g. a model-stated distribution) MUST NOT
  // cross a hard threshold, and its near-ties are not evidence of equivalent options. The stated
  // probability is still recorded on the receipt (shadow evidence for held-out calibration).
  if (answer.calibration === 'uncalibrated') {
    const stated = answer.probabilities?.[answer.value];
    return fallback('uncalibrated', Number.isFinite(stated) ? stated : null);
  }
  if (ownerPreference ?? OWNER_PREFERENCE_KEYS.includes(decisionKey)) {
    const eq = detectEquivalence({ probabilities: answer.probabilities, candidates, margin: policy.equivalenceMargin, excluded });
    // V5-14: a valid saved owner preference among the tied options settles the tie without asking again
    // (the high-risk guard still applies); otherwise the owner gets one simple choice.
    const saved = policy.preferences?.[decisionKey];
    if (eq && saved && eq.options.includes(saved) && (typeof guard !== 'function' || guard(saved) === true)) {
      return {
        applied: true,
        value: saved,
        reason: 'saved-preference',
        receipt: receiptOf({
          ...base, applied: true, reason: 'saved-preference', appliedValue: saved, confidence: answer.probabilities?.[saved] ?? null,
          eligibility: { source: 'saved-preference', tiedOptions: eq.options, margin: eq.margin, guard: typeof guard === 'function' ? 'passed' : 'none' },
        }),
      };
    }
    if (eq) {
      return fallback('equivalent-options', null, {
        kind: 'simple-choice',
        recommended: eq.recommended,
        difference: eq.difference,
        options: eq.options.map((value, i) => ({ value, recommended: i === 0 })),
      });
    }
  }
  const confidence = Number.isFinite(answer.confidence)
    ? answer.confidence
    : Number.isFinite(answer.probabilities?.[answer.value]) ? answer.probabilities[answer.value] : null;
  if (confidence === null) return fallback('no-confidence');
  if (confidence < threshold) return fallback('low-confidence', confidence);
  if (typeof guard === 'function' && guard(answer.value) !== true) return fallback('guard-blocked', confidence);
  return {
    applied: true,
    value: answer.value,
    reason: null,
    receipt: receiptOf({
      ...base, applied: true, reason: null, appliedValue: answer.value, confidence,
      eligibility: { source: 'model', inCandidates: true, confidenceAtLeast: threshold, guard: typeof guard === 'function' ? 'passed' : 'none' },
    }),
  };
}
