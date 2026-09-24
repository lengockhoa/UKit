// decisionAdapter.js (TASK-010, SPEC §5 DF-FR07) — read-only adapter over
// decision receipts produced by `src/decision/shadow.js`
// (runShadowDecisions → receipt) and `src/decision/preflight.js`
// (applyPreflight → receipt). Receipts are consumed as provenance inputs,
// never re-executed and never treated as a second completion gate.
//
//   adaptDecisionReceipts(receipts, options?) → records[]
//
// Each receipt becomes one `decision.made` record (record_type 'decision',
// origin.experiment required by the schema). `applied` is true ONLY when
// the receipt carries host acknowledgement — `status: 'applied'` or
// `acknowledged: true` (preflight.js: a suggestion is never applied
// without acknowledgement). A shadow-stage or unacknowledged receipt
// records `applied: false`: selected ≠ applied.

import {
  isPlainObject,
  asString,
  asStringArray,
  asIsoTime,
  createAdapterContext,
  emitRecord,
} from './common.js';

export function adaptDecisionReceipts(receipts, options = {}) {
  if (!Array.isArray(receipts)) return [];
  const ctx = createAdapterContext({ writerId: 'adapter-decision', ...options });
  const records = [];

  for (const receipt of receipts) {
    if (!isPlainObject(receipt)) continue;
    const applied = receipt.status === 'applied' || receipt.acknowledged === true;
    const record = emitRecord(ctx, {
      record_type: 'decision',
      semantic_name: 'decision.made',
      wall_time_utc: asIsoTime(receipt.ts) ?? asIsoTime(receipt.createdAt),
      origin: {
        experiment: asString(receipt.experiment) ?? 'decision-plane',
        stage: asString(receipt.stage),
        checkpoint: asString(receipt.checkpoint),
      },
      payload: {
        batch_id: asString(receipt.batchId),
        stage: asString(receipt.stage),
        outcome_class: asString(receipt.outcomeClass),
        latency_class: asString(receipt.latencyClass),
        fallback_code: asString(receipt.fallbackCode),
        decision_keys: asStringArray(receipt.decisionKeys),
        probability_bands: isPlainObject(receipt.probabilityBands) ? receipt.probabilityBands : {},
        agreement: isPlainObject(receipt.agreement) ? receipt.agreement : null,
        selected: true,
        applied,
        confirmation: asString(receipt.confirmation),
        evidence_refs: asStringArray(receipt.evidenceRefs),
      },
    });
    if (record) records.push(record);
  }

  return records;
}
