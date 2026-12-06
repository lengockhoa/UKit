// M3 held-out evaluation: reference labels are derived by a deterministic rule labeler, never by the
// evaluated model. Pure helpers: labeling with provenance, blind payloads, Cohen's kappa, promotion gate.

export const HELD_OUT_LABEL_RULE = 'rule:holdout3Bucket@v1(severity,solStatus)';
export const DEFAULT_HELD_OUT_GATE = Object.freeze({ minKappa: 0.6, minAccuracy: 0.85, minItems: 50 });
export const LABEL_SOURCES = Object.freeze([HELD_OUT_LABEL_RULE]);
const BUCKETS = ['Act on', 'Consider', 'Noted', 'Dismissed'];

// Same mapping as scripts/bench/decision-prompt-eval.mjs holdout3Bucket: a function of the reviewer's
// severity and the finding's FINAL adjudicated status only. null = no ground truth (skipped).
export function referenceBucket(severity, status) {
  const real = status === 'VERIFIED' || status === 'CLOSED';
  if (status === 'DISPUTED' || status === 'REJECTED') return 'Dismissed';
  if (real && (severity === 'critical' || severity === 'major' || severity === 'important')) return 'Act on';
  if (real && severity === 'minor') return 'Noted';
  if (real && severity === 'suggestion') return 'Consider';
  return null;
}

export function referenceLabelFor(item, deterministicBucket = null) {
  const label = referenceBucket(item?.severity, item?.solStatus);
  if (!label) return null;
  return { id: item.id, label, labelSource: HELD_OUT_LABEL_RULE, ...(deterministicBucket ? { routerBaseline: deterministicBucket } : {}) };
}

// Every reference item must name a known source; the evaluated model can never be a source.
export function validateReferenceLabels(items) {
  const errors = [];
  const seen = new Set();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || typeof it.id !== 'string') { errors.push('item without id'); continue; }
    if (seen.has(it.id)) errors.push(`${it.id}: duplicate id`);
    seen.add(it.id);
    if (!BUCKETS.includes(it.label)) errors.push(`${it.id}: invalid label`);
    if (!LABEL_SOURCES.includes(it.labelSource)) errors.push(`${it.id}: missing or unknown labelSource`);
  }
  return errors;
}

const HIDDEN_KEYS = new Set(['expect', 'label', 'labelSource', 'routerBaseline', 'draftExpect', 'solStatus', 'note']);
// What the model may see: the case with every label/provenance key removed (deep).
export function blindPayload(value) {
  if (Array.isArray(value)) return value.map(blindPayload);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !HIDDEN_KEYS.has(k)).map(([k, v]) => [k, blindPayload(v)]));
  }
  return value;
}

// pairs: [{ reference, predicted }]. kappa is null when undefined (no items, or chance agreement = 1).
export function cohenKappa(pairs) {
  const n = pairs.length;
  if (!n) return null;
  const cats = [...new Set(pairs.flatMap((p) => [p.reference, p.predicted]))];
  const po = pairs.filter((p) => p.reference === p.predicted).length / n;
  let pe = 0;
  for (const c of cats) pe += (pairs.filter((p) => p.reference === c).length / n) * (pairs.filter((p) => p.predicted === c).length / n);
  if (pe === 1) return po === 1 ? 1 : null;
  return (po - pe) / (1 - pe);
}

export function scoreAgreement(pairs, gate = DEFAULT_HELD_OUT_GATE) {
  const g = { ...DEFAULT_HELD_OUT_GATE, ...gate };
  const items = pairs.length;
  const accuracy = items ? pairs.filter((p) => p.reference === p.predicted).length / items : null;
  const kappa = cohenKappa(pairs);
  const reasons = [];
  if (items < g.minItems) reasons.push(`items ${items} < ${g.minItems}`);
  if (kappa === null || kappa < g.minKappa) reasons.push(`kappa ${kappa === null ? 'undefined' : kappa.toFixed(3)} < ${g.minKappa}`);
  if (accuracy === null || accuracy < g.minAccuracy) reasons.push(`accuracy ${accuracy === null ? 'n/a' : accuracy.toFixed(3)} < ${g.minAccuracy}`);
  return { items, accuracy, kappa, gate: g, promotable: reasons.length === 0, reasons };
}
