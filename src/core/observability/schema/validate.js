// validateSemanticRecord — SPEC §8 contract.
//
//   validateSemanticRecord(record, context?) → { ok: boolean, errors: string[] }
//
// Validates one semantic envelope against SCHEMA_VERSION 1. Never throws:
// malformed input returns { ok: false, errors }. Unknown ENVELOPE fields
// reject (the envelope is the frozen contract surface — DF2-FR01); unknown
// payload fields are tolerated. Unknown REQUIRED-field values
// (schema_version, record_type, semantic_name, vocabularies) are rejected.
//
// `context` is optional cross-record state for stream validation:
//   { knownSpanIds?: Set<string>, seenSequences?: Set<string> }
// knownSpanIds holds span_ids already observed in the trace; seenSequences
// holds `${boot_id}|${writer_id}|${sequence}` keys. The validator only READS
// context — callers add the record's own span/sequence after accepting it.
// Without context, per-record checks still run; cross-record checks are
// skipped rather than invented (the validator never fabricates causality).

import {
  SCHEMA_VERSION,
  ENVELOPE_FIELDS,
  REQUIRED_ENVELOPE_FIELDS,
  RECORD_TYPES,
  PRIVACY_CLASSES,
  IMPORTANCE_LEVELS,
  RESOURCE_SOURCES,
  CONFIDENCE_TYPES,
  USAGE_CATEGORY_KEYS,
  USAGE_CATEGORIES_FIELD,
} from './constants.js';
import { SEMANTIC_REGISTRY, REASON_CODES } from './registry.js';

const OPTIONAL_ID_FIELDS = [
  'trace_id',
  'span_id',
  'parent_span_id',
  'execution_id',
  'session_id',
  'project_ref',
  'agent_id',
  'project_instance_id',
];
const REASON_CODE_FIELDS = ['error_code', 'reason_code', 'wait_code'];
// Fields a v1 reader knows about: the frozen envelope plus the stamp
// sanitizeObserved adds before persistence. Anything else at the top level
// is an unknown envelope field and rejects.
const KNOWN_ENVELOPE_FIELDS = new Set([...ENVELOPE_FIELDS, 'redaction_version']);
// DF2-FR01: correlation ids are bounded opaque strings.
const MAX_ID_FIELD_CHARS = 128;
const ISO_8601_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function validateOrigin(record, errors) {
  const origin = record.origin;
  switch (record.record_type) {
    case 'fact':
      // Observed facts carry no provenance origin; an origin field, if present,
      // must still be an object so downstream readers can rely on its shape.
      if (origin !== undefined && origin !== null && !isPlainObject(origin)) {
        errors.push('origin must be an object when present');
      }
      return;
    case 'derived':
      if (!isPlainObject(origin)) {
        errors.push('record_type "derived" requires origin with derived_from');
        return;
      }
      if (!Array.isArray(origin.derived_from) || origin.derived_from.length === 0) {
        errors.push('origin.derived_from must be a non-empty array of source record refs');
      }
      return;
    case 'evaluation':
      if (!isPlainObject(origin)) {
        errors.push('record_type "evaluation" requires origin with evaluator and confidence');
        return;
      }
      if (!isNonEmptyString(origin.evaluator)) {
        errors.push('origin.evaluator must name the evaluator that produced the judgment');
      }
      if (!CONFIDENCE_TYPES.includes(origin.confidence)) {
        errors.push(`origin.confidence must be one of ${CONFIDENCE_TYPES.join('|')} (got ${JSON.stringify(origin.confidence)})`);
      }
      return;
    case 'decision':
      if (!isPlainObject(origin)) {
        errors.push('record_type "decision" requires origin with experiment provenance');
        return;
      }
      if (!isNonEmptyString(origin.experiment)) {
        errors.push('origin.experiment must reference the experiment the decision belongs to');
      }
      return;
    default:
      return;
  }
}

// Schema v1.3 additive payload extension (SPEC §5 FR-02): typed per-category
// token usage on model.completed|failed. Additive — records without the
// field validate exactly as before; an absent category reads as unknown.
function validateUsageCategories(payload, semanticName, errors) {
  const categories = payload[USAGE_CATEGORIES_FIELD];
  if (categories === undefined || categories === null) return;

  if (semanticName !== 'model.completed' && semanticName !== 'model.failed') {
    errors.push(`payload.${USAGE_CATEGORIES_FIELD} is only valid on model.completed|model.failed`);
    return;
  }
  if (!isPlainObject(categories)) {
    errors.push(`payload.${USAGE_CATEGORIES_FIELD} must be an object keyed by usage category`);
    return;
  }
  for (const [key, category] of Object.entries(categories)) {
    if (!USAGE_CATEGORY_KEYS.includes(key)) {
      errors.push(`payload.${USAGE_CATEGORIES_FIELD}.${key} is not a known usage category (allowed: ${USAGE_CATEGORY_KEYS.join('|')})`);
      continue;
    }
    if (!isPlainObject(category)) {
      errors.push(`payload.${USAGE_CATEGORIES_FIELD}.${key} must be an object {value, source}`);
      continue;
    }
    if (!RESOURCE_SOURCES.includes(category.source)) {
      errors.push(`payload.${USAGE_CATEGORIES_FIELD}.${key}.source must be one of ${RESOURCE_SOURCES.join('|')} (got ${JSON.stringify(category.source)})`);
    }
    const { value } = category;
    if (value === null) {
      if (category.source !== 'UNKNOWN') {
        errors.push(`payload.${USAGE_CATEGORIES_FIELD}.${key}.value must be null only when source is UNKNOWN`);
      }
    } else if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      errors.push(`payload.${USAGE_CATEGORIES_FIELD}.${key}.value must be a finite integer >= 0 or null`);
    } else if (category.source === 'UNKNOWN') {
      errors.push(`payload.${USAGE_CATEGORIES_FIELD}.${key}.value must be null when source is UNKNOWN — unknown is never 0`);
    }
  }
}

function validatePayload(payload, semanticName, errors) {
  validateUsageCategories(payload, semanticName, errors);
  if (payload.resource !== undefined && payload.resource !== null) {
    const resource = payload.resource;
    if (!isPlainObject(resource)) {
      errors.push('payload.resource must be an object {value, source}');
    } else {
      if (!RESOURCE_SOURCES.includes(resource.source)) {
        errors.push(`payload.resource.source must be one of ${RESOURCE_SOURCES.join('|')} (got ${JSON.stringify(resource.source)})`);
      }
      if (resource.value !== null && resource.value !== undefined && typeof resource.value !== 'number') {
        errors.push('payload.resource.value must be a number or null (null only with source UNKNOWN)');
      }
      if (typeof resource.value === 'number' && resource.source === 'UNKNOWN') {
        errors.push('payload.resource.value must be null when source is UNKNOWN — unknown is never 0');
      }
    }
  }
  for (const field of REASON_CODE_FIELDS) {
    const code = payload[field];
    if (code !== undefined && code !== null && !Object.hasOwn(REASON_CODES, code)) {
      errors.push(`payload.${field} ${JSON.stringify(code)} is not in the reason-code registry`);
    }
  }
  // Confidence is either the typed enum (v1) or the v1.1 scored shape
  // {type: CONFIDENCE_TYPE, value: finite number} used by anomaly.detected.
  if (payload.confidence !== undefined && payload.confidence !== null) {
    if (isPlainObject(payload.confidence)) {
      if (!CONFIDENCE_TYPES.includes(payload.confidence.type)) {
        errors.push(`payload.confidence.type must be one of ${CONFIDENCE_TYPES.join('|')} (got ${JSON.stringify(payload.confidence.type)})`);
      }
      if (typeof payload.confidence.value !== 'number' || !Number.isFinite(payload.confidence.value)) {
        errors.push('payload.confidence.value must be a finite number');
      }
    } else if (!CONFIDENCE_TYPES.includes(payload.confidence)) {
      errors.push(`payload.confidence must be one of ${CONFIDENCE_TYPES.join('|')}`);
    }
  }
  if (payload.telemetry_complete !== undefined && typeof payload.telemetry_complete !== 'boolean') {
    errors.push('payload.telemetry_complete must be a boolean');
  }
  // Duration is always milliseconds — a unit-suffixed string or non-finite
  // number is malformed, never a unit conversion request.
  if (payload.duration_ms !== undefined && payload.duration_ms !== null) {
    if (typeof payload.duration_ms !== 'number' || !Number.isFinite(payload.duration_ms) || payload.duration_ms < 0) {
      errors.push('payload.duration_ms must be a non-negative finite number (unit is always milliseconds)');
    }
  }
}

export function validateSemanticRecord(record, context) {
  const errors = [];

  if (!isPlainObject(record)) {
    return { ok: false, errors: ['record must be a plain object'] };
  }


  // The envelope is the frozen contract surface: any top-level key outside
  // the known field set (envelope + the persisted redaction stamp) rejects.
  // New fields arrive only via schema-versioned additive releases.
  for (const key of Object.keys(record)) {
    if (!KNOWN_ENVELOPE_FIELDS.has(key)) {
      errors.push(`unknown envelope field: ${key}`);
    }
  }

  for (const field of REQUIRED_ENVELOPE_FIELDS) {
    if (record[field] === undefined || record[field] === null) {
      errors.push(`missing required field: ${field}`);
    }
  }
  // Bail early on missing requireds — type checks below assume presence.
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  if (!Number.isInteger(record.schema_version)) {
    errors.push('schema_version must be an integer');
  } else if (record.schema_version !== SCHEMA_VERSION) {
    errors.push(`unsupported schema version: ${record.schema_version} (supported: ${SCHEMA_VERSION})`);
  }

  if (!RECORD_TYPES.includes(record.record_type)) {
    errors.push(`record_type must be one of ${RECORD_TYPES.join('|')} (got ${JSON.stringify(record.record_type)})`);
  }

  if (!isNonEmptyString(record.semantic_name)) {
    errors.push('semantic_name must be a non-empty string');
  } else if (!Object.hasOwn(SEMANTIC_REGISTRY, record.semantic_name)) {
    errors.push(`unknown semantic name: ${record.semantic_name}`);
  }

  if (!isNonEmptyString(record.record_id)) errors.push('record_id must be a non-empty string');
  if (!isNonEmptyString(record.boot_id)) errors.push('boot_id must be a non-empty string');
  if (!isNonEmptyString(record.writer_id)) errors.push('writer_id must be a non-empty string');

  if (!Number.isInteger(record.sequence) || record.sequence < 0) {
    errors.push('sequence must be a non-negative integer');
  }

  // Strict ISO-8601 (RFC 3339 profile) — Date.parse alone accepts non-ISO
  // strings like 'Jan 1, 2026', which would diverge from the JSON-schema
  // mirror's `format: date-time`.
  if (typeof record.wall_time_utc !== 'string'
    || !ISO_8601_RE.test(record.wall_time_utc)
    || Number.isNaN(Date.parse(record.wall_time_utc))) {
    errors.push('wall_time_utc must be an ISO-8601 timestamp string');
  }

  if (record.monotonic_ns !== undefined && record.monotonic_ns !== null) {
    if (typeof record.monotonic_ns !== 'number' || !Number.isFinite(record.monotonic_ns) || record.monotonic_ns < 0) {
      errors.push('monotonic_ns must be a non-negative number when present');
    }
  }

  if (!IMPORTANCE_LEVELS.includes(record.importance)) {
    errors.push(`importance must be one of ${IMPORTANCE_LEVELS.join('|')} (got ${JSON.stringify(record.importance)})`);
  }
  if (!PRIVACY_CLASSES.includes(record.privacy_class)) {
    errors.push(`privacy_class must be one of ${PRIVACY_CLASSES.join('|')} (got ${JSON.stringify(record.privacy_class)})`);
  } else {
    // Registry privacy floor: a record may raise (restrict) its class above
    // the registry entry's rank but never lower it — sanitizers treat the
    // registry value as the floor of scrutiny.
    const entry = SEMANTIC_REGISTRY[record.semantic_name];
    if (entry && PRIVACY_CLASSES.indexOf(record.privacy_class) < PRIVACY_CLASSES.indexOf(entry.privacy_class)) {
      errors.push(`privacy_class ${JSON.stringify(record.privacy_class)} is below the registry floor ${entry.privacy_class} for ${record.semantic_name}`);
    }
  }

  for (const field of OPTIONAL_ID_FIELDS) {
    const value = record[field];
    if (value !== undefined && value !== null && typeof value !== 'string') {
      errors.push(`${field} must be a string or null`);
    }
  }

  // DF2-FR01 v1.1 additive shapes — correlation ids are bounded opaque
  // strings; sampling stamps the policy that produced this record.
  for (const field of ['agent_id', 'project_instance_id']) {
    const value = record[field];
    if (value !== undefined && value !== null) {
      if (typeof value !== 'string' || value.length === 0 || value.length > MAX_ID_FIELD_CHARS) {
        errors.push(`${field} must be a non-empty string of at most ${MAX_ID_FIELD_CHARS} characters`);
      }
    }
  }
  if (record.sampling !== undefined && record.sampling !== null) {
    const sampling = record.sampling;
    if (!isPlainObject(sampling)) {
      errors.push('sampling must be an object {policy_version, rate}');
    } else {
      if (!isNonEmptyString(sampling.policy_version) || sampling.policy_version.length > MAX_ID_FIELD_CHARS) {
        errors.push(`sampling.policy_version must be a non-empty string of at most ${MAX_ID_FIELD_CHARS} characters`);
      }
      if (typeof sampling.rate !== 'number' || !Number.isFinite(sampling.rate) || sampling.rate < 0 || sampling.rate > 1) {
        errors.push('sampling.rate must be a number in [0, 1]');
      }
    }
  }

  if (!isPlainObject(record.payload)) {
    errors.push('payload must be an object');
  } else {
    validatePayload(record.payload, record.semantic_name, errors);
  }

  if (RECORD_TYPES.includes(record.record_type)) {
    validateOrigin(record, errors);
  }

  // Cross-record checks — only when the caller supplies stream context.
  if (context) {
    const parent = record.parent_span_id;
    if (typeof parent === 'string' && parent.length > 0) {
      // A parent link is a causality claim: it needs monotonic evidence —
      // wall_time_utc alone never orders records across writers/clocks.
      if (record.monotonic_ns === undefined || record.monotonic_ns === null) {
        errors.push('parent_span_id asserts causality but monotonic_ns is absent — wall time alone cannot order records');
      }
      if (context.knownSpanIds && !context.knownSpanIds.has(parent)) {
        errors.push(`orphan parent_span_id: ${parent} not observed in this trace`);
      }
    }
    if (context.seenSequences && Number.isInteger(record.sequence)) {
      const key = `${record.boot_id}|${record.writer_id}|${record.sequence}`;
      if (context.seenSequences.has(key)) {
        errors.push(`duplicate sequence ${record.sequence} for writer ${record.writer_id} boot ${record.boot_id}`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
