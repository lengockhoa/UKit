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
]);

export function resolveAcceptPolicy(config = null, planeStage = 'off') {
  const raw = config?.decisionPlane?.accept;
  const t = raw?.confidenceThreshold;
  return {
    enabled: (planeStage === 'canary' || planeStage === 'default') && config?.decisionPlane?.enabled !== false && raw?.enabled === true,
    threshold: Number.isFinite(t) && t > 0 && t <= 1 ? t : DEFAULT_ACCEPT_THRESHOLD,
    keys: ACCEPT_DECISION_KEYS,
  };
}

function receiptOf({ decisionKey, applied, reason, previousValue, appliedValue, confidence, threshold, result }) {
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
  };
}

/**
 * @param {{decisionKey:string, deterministicValue:string|null, candidates:string[], result:object|null,
 *          policy:{enabled:boolean,threshold:number}, guard?:(value:string)=>boolean}} args
 * guard returns true when the accepted value is allowed (e.g. does not contradict a deterministic floor).
 * @returns {{applied:boolean, value:string|null, reason:string|null, receipt:object}}
 */
export function decideAcceptance({ decisionKey, deterministicValue, candidates = [], result = null, policy, guard = null } = {}) {
  const threshold = policy?.threshold ?? DEFAULT_ACCEPT_THRESHOLD;
  const base = { decisionKey, previousValue: deterministicValue ?? null, threshold, result };
  const fallback = (reason, confidence = null) => ({
    applied: false,
    value: deterministicValue ?? null,
    reason,
    receipt: receiptOf({ ...base, applied: false, reason, confidence }),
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
  if (!candidates.includes(answer.value)) return fallback('off-candidate');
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
    receipt: receiptOf({ ...base, applied: true, reason: null, appliedValue: answer.value, confidence }),
  };
}
