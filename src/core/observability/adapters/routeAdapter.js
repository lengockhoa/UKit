// routeAdapter.js (TASK-010, SPEC §5 DF-FR07/DF-FR08) — read-only adapter
// over the route-audit + exec-ledger join owned by
// `src/diagnostics/routeOutcomes.js` (`collectRouteOutcomes(projectRoot,
// { limitLedgers })`). This module never reads files itself and never
// modifies the owner: callers pass the joined rows through and receive
// sanitized semantic records back.
//
//   adaptRouteOutcomes(rows, options?) → records[]
//
// `rows` accepts either joined pairs `{ audit, ledger }` or flat owner
// rows carrying the same field names. Only safe metadata crosses the
// boundary: requestKey (opaque ref), taskType/executionMode, write and
// verification outcome booleans, repeat/rescue codes, receipt refs, and
// typed resource usage. Raw paths, transcripts, verdicts, blockers and
// receipt content are never copied — the privacy gate is the boundary,
// not field selection alone.
//
// DF-FR08: when a ledger row reports a model attempt, a `model.*` record
// is emitted with typed resource usage — provider-reported counts keep
// their source, estimates are marked ESTIMATED, and absent host data is
// `{ value: null, source: 'UNKNOWN' }` with `telemetry_complete: false`.
// Unknown is never 0 and never fabricated.

import {
  isPlainObject,
  asString,
  asStringArray,
  asIsoTime,
  createAdapterContext,
  emitRecord,
} from './common.js';

const RESOURCE_SOURCES = new Set(['PROVIDER', 'LOCAL_TOKENIZER', 'ESTIMATED', 'UNKNOWN']);

function normalizeRow(row) {
  if (!isPlainObject(row)) return null;
  const audit = isPlainObject(row.audit) ? row.audit : row;
  const ledger = isPlainObject(row.ledger) ? row.ledger : row;
  const requestKey = asString(audit.requestKey) ?? asString(ledger.requestKey);
  if (!requestKey) return null;
  return { audit, ledger, requestKey };
}

function executionSemantic(audit, ledger) {
  if (audit.rescueMode != null) return 'execution.blocked';
  if (ledger.writeAttempted === true && ledger.writeSucceeded !== true) return 'execution.failed';
  if (ledger.verificationFailed === true) return 'execution.failed';
  if (ledger.writeSucceeded === true) return 'execution.completed';
  // Audit-only row: the route happened but no ledger evidence exists —
  // report the start, never a fabricated outcome.
  return 'execution.started';
}

function receiptRefs(ledger) {
  if (!Array.isArray(ledger.receipts)) return [];
  const refs = [];
  for (const receipt of ledger.receipts.slice(0, 32)) {
    const ref = asString(receipt?.receiptId) ?? asString(receipt?.id);
    if (ref) refs.push(ref);
  }
  return refs;
}

function modelResource(model) {
  const usage = isPlainObject(model.usage) ? model.usage : {};
  const reported = usage.totalTokens ?? usage.tokens ?? model.totalTokens ?? model.tokens;
  const estimated = usage.estimatedTokens ?? model.estimatedTokens;
  let value = null;
  let source = 'UNKNOWN';
  if (typeof reported === 'number' && Number.isFinite(reported)) {
    value = reported;
    source = RESOURCE_SOURCES.has(usage.source) && usage.source !== 'UNKNOWN'
      ? usage.source
      : 'PROVIDER';
  } else if (typeof estimated === 'number' && Number.isFinite(estimated)) {
    value = estimated;
    source = 'ESTIMATED';
  }
  return { value, source };
}

export function adaptRouteOutcomes(rows, options = {}) {
  if (!Array.isArray(rows)) return [];
  const ctx = createAdapterContext({ writerId: 'adapter-route', ...options });
  const records = [];

  for (const raw of rows) {
    const row = normalizeRow(raw);
    if (!row) continue;
    const { audit, ledger, requestKey } = row;

    const payload = {
      request_key: requestKey,
      task_type: asString(audit.taskType),
      execution_mode: asString(audit.executionMode),
      write_attempted: ledger.writeAttempted === true,
      write_succeeded: ledger.writeSucceeded === true,
      verification_attempted: ledger.verificationAttempted === true,
      verification_succeeded: ledger.verificationSucceeded === true,
      verification_failed: ledger.verificationFailed === true,
      repeat_count: Number.isInteger(audit.repeatCount) ? audit.repeatCount : 0,
      rescue_mode: asString(audit.rescueMode),
      receipt_refs: receiptRefs(ledger),
      telemetry_complete: isPlainObject(row.ledger),
    };
    const exec = emitRecord(ctx, {
      semantic_name: executionSemantic(audit, ledger),
      wall_time_utc: asIsoTime(audit.ts) ?? asIsoTime(ledger.updatedAt),
      payload,
    });
    if (exec) records.push(exec);

    const model = isPlainObject(ledger.model) ? ledger.model : null;
    if (model) {
      const resource = modelResource(model);
      const failed = model.failed === true || asString(model.status) === 'failed';
      const modelRecord = emitRecord(ctx, {
        semantic_name: failed ? 'model.failed' : 'model.completed',
        wall_time_utc: asIsoTime(audit.ts) ?? asIsoTime(ledger.updatedAt),
        payload: {
          request_key: requestKey,
          duration_ms:
            typeof model.durationMs === 'number' && Number.isFinite(model.durationMs)
              ? model.durationMs
              : null,
          resource,
          telemetry_complete: resource.source !== 'UNKNOWN',
        },
      });
      if (modelRecord) records.push(modelRecord);
    }
  }

  return records;
}
