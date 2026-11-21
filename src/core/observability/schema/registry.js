// Frozen semantic-name + reason-code registry — SPEC §5 DF-FR03, §7.
//
// Lifecycle: entries are append-only. A breaking semantic change (renamed
// meaning, changed unit, narrowed privacy) requires a NEW name or a new
// SCHEMA_VERSION major — never an in-place edit of an existing entry.
// `introduced_version` records the schema version that first defined the
// entry; the registry test asserts it on every entry so later additions are
// always new, dated entries.
//
// `privacy_class` is the default ceiling for the semantic name; a record's
// own `privacy_class` may raise it (e.g. a trace carrying user content) but
// sanitizers treat the registry value as the floor of scrutiny.

import { PRIVACY_CLASSES } from './constants.js';

const V1 = '1';
const V1_1 = '1.1';
const V1_2 = '1.2';
const V1_3 = '1.3';

export const SEMANTIC_REGISTRY = Object.freeze({
  'execution.started': {
    definition: 'An execution unit (task/episode) began. Span root for the execution.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'execution.completed': {
    definition: 'An execution unit finished successfully. Payload carries outcome and duration.',
    unit: 'ms',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'execution.failed': {
    definition: 'An execution unit terminated with failure. Payload carries error_code.',
    unit: 'ms',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'execution.blocked': {
    definition: 'An execution unit stopped on an unmet precondition or gate.',
    unit: 'ms',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'tool.started': {
    definition: 'A tool invocation began. Payload may name the tool; arguments stay redacted.',
    unit: 'event',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'tool.completed': {
    definition: 'A tool invocation finished. Payload carries duration; output stays redacted.',
    unit: 'ms',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'tool.failed': {
    definition: 'A tool invocation failed. Payload carries error_code; stderr stays redacted.',
    unit: 'ms',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'model.started': {
    definition: 'A model attempt began. Payload carries attempt_index.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'model.completed': {
    definition: 'A model attempt finished. Payload carries duration and typed resource usage.',
    unit: 'ms',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'model.failed': {
    definition: 'A model attempt failed. Payload carries error_code and typed resource usage.',
    unit: 'ms',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'cache.hit': {
    definition: 'A cache lookup resolved from cache. Payload identifies the cache seam, not content.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'aggregate',
    introduced_version: V1,
    deprecated: null,
  },
  'cache.miss': {
    definition: 'A cache lookup did not resolve from cache.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'aggregate',
    introduced_version: V1,
    deprecated: null,
  },
  'verification.completed': {
    definition: 'A verification step ran to completion. Payload carries the verdict, not raw output.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'context.item.injected': {
    definition: 'A context item (e.g. user correction) entered the episode. Kind only, never content.',
    unit: 'event',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'decision.made': {
    definition: 'An optimization or routing decision was recorded with experiment provenance.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'telemetry.dropped': {
    definition: 'Telemetry records were dropped or sampled. Payload carries reason_code and count.',
    unit: 'records',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'telemetry.recovered': {
    definition: 'Previously incomplete telemetry recovered (e.g. partial tail repaired).',
    unit: 'records',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  'telemetry.redacted': {
    definition: 'A record or field was redacted before persistence. Payload carries the field path.',
    unit: 'fields',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
    deprecated: null,
  },
  // --- schema v1.1 additions (DF2-FR01, append-only) ---
  'memory.write': {
    definition: 'A memory item was written to the store. Payload carries counts, kinds and an opaque ref — never content.',
    unit: 'items',
    privacy_class: 'sensitive',
    retention_hint: 'aggregate',
    introduced_version: V1_1,
    deprecated: null,
  },
  'memory.retrieved': {
    definition: 'Memory items were retrieved for a task. Payload carries counts, kinds and an opaque ref — never content.',
    unit: 'items',
    privacy_class: 'sensitive',
    retention_hint: 'aggregate',
    introduced_version: V1_1,
    deprecated: null,
  },
  'retrieval.query': {
    definition: 'A retrieval query ran against memory or context stores. Payload carries the query kind, result count and duration — never query text.',
    unit: 'ms',
    privacy_class: 'internal',
    retention_hint: 'aggregate',
    introduced_version: V1_1,
    deprecated: null,
  },
  'outcome.observed': {
    definition: 'A user or system outcome signal was observed and linked to a trace or execution ref. Payload carries verdict, kind, source and evidence_refs.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1_1,
    deprecated: null,
  },
  'anomaly.detected': {
    definition: 'A deterministic detector flagged an anomalous trace. Payload carries detector, kind, evidence_refs, typed confidence and cohort_key.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1_1,
    deprecated: null,
  },
  'telemetry.crashed': {
    definition: 'The host process crashed or exited abnormally; capture wrote a bounded crash file. Payload carries signal/error kind codes and a digest — never stacks or paths.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1_1,
    deprecated: null,
  },
  // --- schema v1.2 additions (TASK-C89-002, SPEC §3 FR-01, append-only) ---
  'subagent.usage': {
    definition: 'One child/subagent run emitted typed usage provenance. Payload carries fingerprint-deduped prompt components with measured bytes and ESTIMATED tokens, provider usage as a typed {value,source} resource, and the observed parent run ref — unknown stays UNKNOWN/null, never 0, never prompt text.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1_2,
    deprecated: null,
  },
});

// Error/wait/reason vocabulary: codes + definitions, no free-text grouping.
// Used by payload.error_code, payload.reason_code and payload.wait_code.
export const REASON_CODES = Object.freeze({
  TOOL_TIMEOUT: {
    definition: 'A tool or model call exceeded its deadline.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  AUTH_FAILED: {
    definition: 'Authentication or authorization was rejected by the provider.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  RATE_LIMITED: {
    definition: 'The provider or host throttled the request.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  MODEL_ERROR: {
    definition: 'The model endpoint returned an error response.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  NETWORK_ERROR: {
    definition: 'A transport-level failure prevented the call.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  QUEUE_OVERFLOW: {
    definition: 'The emit queue exceeded its bound; records were dropped.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  SAMPLED_OUT: {
    definition: 'The record was excluded by the configured sampling policy.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  HOST_BLIND: {
    definition: 'The host does not expose the field; value stays explicitly unknown.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  FLUSH_FAILED: {
    definition: 'A recorder flush could not persist its batch; user task unaffected.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  DISK_FULL: {
    definition: 'The storage volume rejected a write for lack of space.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  PERMISSION_DENIED: {
    definition: 'The filesystem or OS denied the operation.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  SCHEMA_MISMATCH: {
    definition: 'A record or bundle failed schema validation.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  CHECKSUM_MISMATCH: {
    definition: 'A segment or bundle digest did not match its manifest.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  PARTIAL_TAIL: {
    definition: 'A segment ended mid-record; the tail was truncated on recovery.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  ROTATED: {
    definition: 'A segment was rotated out by retention or cap policy.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  REDACTED_FIELD: {
    definition: 'A payload field was removed by the privacy gate before persistence.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  USER_CANCELLED: {
    definition: 'The user aborted the operation.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  GATE_BLOCKED: {
    definition: 'A completion or security gate stopped the execution.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  WAITING_ON_TOOL: {
    definition: 'The span is waiting on a tool result.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  WAITING_ON_MODEL: {
    definition: 'The span is waiting on a model response.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  WAITING_ON_USER: {
    definition: 'The span is waiting on user input.',
    unit: null,
    introduced_version: V1,
    deprecated: null,
    privacy_class: 'internal',
  },
  CONFIG_INVALID: {
    definition: 'Sampling configuration was malformed; sampling disabled for this boot.',
    unit: null,
    introduced_version: V1_1,
    deprecated: null,
    privacy_class: 'internal',
  },
  CONTEXT_PRESSURE_DETECTED: {
    definition: "Context usage crossed the rescue pressure threshold.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  CHECKPOINT_SAVED: {
    definition: "A mission checkpoint was persisted before compaction or rollover.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  COMPACT_STARTED: {
    definition: "A compaction began.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  COMPACT_SUCCEEDED: {
    definition: "A compaction finished successfully.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  COMPACT_FAILED: {
    definition: "A compaction failed; payload carries the redacted failure fingerprint.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  RECOVERY_STARTED: {
    definition: "The rescue supervisor began recovery outside the failed session.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  OFFLINE_CONTEXT_REBUILT: {
    definition: "The restore bundle was rebuilt offline from durable records.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  SESSION_ROLLOVER_STARTED: {
    definition: "A clean replacement session was requested for the mission.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  SESSION_ROLLOVER_SUCCEEDED: {
    definition: "A replacement session process was started (not proof of progress).",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  SESSION_RESTORED: {
    definition: "The replacement session loaded the restore bundle.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  MISSION_CONTINUED: {
    definition: "Evidence that the mission advanced in the replacement session.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  RECOVERY_BLOCKED: {
    definition: "Recovery stopped on a terminal blocker (auth, owner STOP, open breaker).",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
  MISSION_COMPLETED_VERIFIED: {
    definition: "The mission completed with valid acceptance evidence. Payloads are redacted.",
    unit: null,
    introduced_version: V1_3,
    deprecated: null,
    privacy_class: 'internal',
  },
});

// Guard: registry privacy classes must stay inside the frozen vocabulary.
for (const [name, entry] of Object.entries(SEMANTIC_REGISTRY)) {
  if (!PRIVACY_CLASSES.includes(entry.privacy_class)) {
    throw new Error(`semantic registry entry ${name} has unknown privacy_class ${entry.privacy_class}`);
  }
}

// Schema v1.3 additive payload extensions (TASK-C98-002, SPEC §5 FR-02).
// The semantic registry is append-only and model.completed|failed cannot be
// re-defined in place, so the typed per-category usage field is versioned
// here instead: a record either carries usage_categories (validated per
// FR-02) or not — absence reads as unknown, never 0.
const USAGE_CATEGORIES_EXTENSION = Object.freeze({
  introduced_version: V1_3,
  definition:
    'Typed per-category token usage: five optional {value, source} resources '
    + '(fresh_input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, reasoning_tokens); '
    + 'value is a non-negative finite integer or null; null only with source UNKNOWN — '
    + 'an absent category or UNKNOWN stays unknown, never 0.',
});

export const PAYLOAD_EXTENSIONS = Object.freeze({
  'model.completed': Object.freeze({ usage_categories: USAGE_CATEGORIES_EXTENSION }),
  'model.failed': Object.freeze({ usage_categories: USAGE_CATEGORIES_EXTENSION }),
});
