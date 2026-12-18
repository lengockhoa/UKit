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
import { USAGE_CATEGORY_KEYS, USAGE_CATEGORIES_FIELD } from '../schema/constants.js';

const RESOURCE_SOURCES = new Set(['PROVIDER', 'LOCAL_TOKENIZER', 'ESTIMATED', 'UNKNOWN']);

// C98 FR-05 producer contract (SPEC §5): `ledger.model.usage.categories`
// carries camelCase counts normalized by the producer (freshInput/cacheRead/
// cacheWrite/output/reasoning); the adapter maps them to the schema category
// keys without interpreting provider-native names.
const USAGE_CATEGORY_INPUT_KEYS = Object.freeze({
  freshInput: 'fresh_input_tokens',
  cacheRead: 'cache_read_tokens',
  cacheWrite: 'cache_write_tokens',
  output: 'output_tokens',
  reasoning: 'reasoning_tokens',
});

function normalizeRow(row) {
  if (!isPlainObject(row)) return null;
  const audit = isPlainObject(row.audit) ? row.audit : row;
  const ledger = isPlainObject(row.ledger) ? row.ledger : row;
  const requestKey = asString(audit.requestKey) ?? asString(ledger.requestKey);
  if (!requestKey) return null;
  // telemetry is complete only when the owner join supplied a real ledger row;
  // an audit-only row (no ledger evidence) must not claim completeness.
  return { audit, ledger, requestKey, hasLedger: isPlainObject(row.ledger) };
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

// C98 FR-05: categories are provider-reported or unknown. A numeric value is
// accepted only when usage.source === 'PROVIDER'; any other source (incl.
// missing/UNKNOWN/ESTIMATED/LOCAL_TOKENIZER), absent key, or non-integer
// value stays `{ value: null, source: 'UNKNOWN' }` — never 0, never derived
// from the aggregate, never estimated. Returns null when no categories
// object is supplied, so the payload field is omitted entirely.
function usageCategories(model) {
  const usage = isPlainObject(model.usage) ? model.usage : {};
  if (!isPlainObject(usage.categories)) return null;
  const categories = {};
  for (const key of USAGE_CATEGORY_KEYS) {
    categories[key] = { value: null, source: 'UNKNOWN' };
  }
  if (usage.source !== 'PROVIDER') return categories;
  for (const [inputKey, categoryKey] of Object.entries(USAGE_CATEGORY_INPUT_KEYS)) {
    const value = usage.categories[inputKey];
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
      categories[categoryKey] = { value, source: 'PROVIDER' };
    }
  }
  return categories;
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
      telemetry_complete: row.hasLedger,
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
      const categories = usageCategories(model);
      const failed = model.failed === true || asString(model.status) === 'failed';
      const modelPayload = {
        request_key: requestKey,
        duration_ms:
          typeof model.durationMs === 'number' && Number.isFinite(model.durationMs)
            ? model.durationMs
            : null,
        resource,
        telemetry_complete: resource.source !== 'UNKNOWN',
      };
      if (categories) modelPayload[USAGE_CATEGORIES_FIELD] = categories;
      const modelRecord = emitRecord(ctx, {
        semantic_name: failed ? 'model.failed' : 'model.completed',
        wall_time_utc: asIsoTime(audit.ts) ?? asIsoTime(ledger.updatedAt),
        payload: modelPayload,
      });
      if (modelRecord) records.push(modelRecord);
    }
  }

  return records;
}
