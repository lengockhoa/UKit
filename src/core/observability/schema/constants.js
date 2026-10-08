// Semantic envelope constants — SPEC §5 DF-FR01/DF-FR02, §7, §8.
// Frozen for C54: additive changes only; a breaking semantic change requires a
// new SCHEMA_VERSION major, never an in-place edit of these vocabularies.

export const SCHEMA_VERSION = 1;

// DF-FR01 envelope. `origin` is the DF-FR02 provenance-layer discriminator:
// required on non-fact records, absent/optional on observed facts.
export const ENVELOPE_FIELDS = Object.freeze([
  'record_type',
  'semantic_name',
  'schema_version',
  'record_id',
  'trace_id',
  'span_id',
  'parent_span_id',
  'execution_id',
  'session_id',
  'project_ref',
  'boot_id',
  'writer_id',
  'sequence',
  'wall_time_utc',
  'monotonic_ns',
  'importance',
  'privacy_class',
  'origin',
  'payload',
  // DF2-FR01 v1.1 additive optional fields (introduced_version '1.1') —
  // multi-agent correlation ids and the recorder's sampling policy stamp.
  'agent_id',
  'project_instance_id',
  'sampling',
]);

export const REQUIRED_ENVELOPE_FIELDS = Object.freeze([
  'record_type',
  'semantic_name',
  'schema_version',
  'record_id',
  'boot_id',
  'writer_id',
  'sequence',
  'wall_time_utc',
  'importance',
  'privacy_class',
  'payload',
]);

// DF-FR02 four provenance layers: observed fact / derived metric /
// evaluated judgment / optimization decision.
export const RECORD_TYPES = Object.freeze(['fact', 'derived', 'evaluation', 'decision']);

// Ordered least → most sensitive. `private` marks canonical private segments
// (append-only redacted facts) that never reach the support view.
export const PRIVACY_CLASSES = Object.freeze(['public', 'internal', 'sensitive', 'private']);

export const IMPORTANCE_LEVELS = Object.freeze(['low', 'normal', 'high', 'critical']);

// DF-FR08: resource usage provenance. Missing host measurements stay UNKNOWN,
// never 0.
export const RESOURCE_SOURCES = Object.freeze(['PROVIDER', 'LOCAL_TOKENIZER', 'ESTIMATED', 'UNKNOWN']);

// Schema v1.3 additive payload extension (C98 FR-02): typed per-category
// token resources on model.completed|failed. Closed key set; an absent
// category reads as unknown — never 0.
export const USAGE_CATEGORY_KEYS = Object.freeze([
  'fresh_input_tokens',
  'cache_read_tokens',
  'cache_write_tokens',
  'output_tokens',
  'reasoning_tokens',
]);

export const USAGE_CATEGORIES_FIELD = 'usage_categories';

// SPEC §7: confidence is always typed and never an instruction authority.
export const CONFIDENCE_TYPES = Object.freeze([
  'HEURISTIC',
  'STATISTICAL',
  'EVALUATOR',
  'CALIBRATED_MODEL',
  'MODEL_SELF_REPORT',
]);
