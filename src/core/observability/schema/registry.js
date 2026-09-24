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

export const SEMANTIC_REGISTRY = Object.freeze({
  'execution.started': {
    definition: 'An execution unit (task/episode) began. Span root for the execution.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'execution.completed': {
    definition: 'An execution unit finished successfully. Payload carries outcome and duration.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'execution.failed': {
    definition: 'An execution unit terminated with failure. Payload carries error_code.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'execution.blocked': {
    definition: 'An execution unit stopped on an unmet precondition or gate.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'tool.started': {
    definition: 'A tool invocation began. Payload may name the tool; arguments stay redacted.',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'tool.completed': {
    definition: 'A tool invocation finished. Payload carries duration; output stays redacted.',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'tool.failed': {
    definition: 'A tool invocation failed. Payload carries error_code; stderr stays redacted.',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'model.started': {
    definition: 'A model attempt began. Payload carries attempt_index.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'model.completed': {
    definition: 'A model attempt finished. Payload carries duration and typed resource usage.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'model.failed': {
    definition: 'A model attempt failed. Payload carries error_code and typed resource usage.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'cache.hit': {
    definition: 'A cache lookup resolved from cache. Payload identifies the cache seam, not content.',
    privacy_class: 'internal',
    retention_hint: 'aggregate',
    introduced_version: V1,
  },
  'cache.miss': {
    definition: 'A cache lookup did not resolve from cache.',
    privacy_class: 'internal',
    retention_hint: 'aggregate',
    introduced_version: V1,
  },
  'verification.completed': {
    definition: 'A verification step ran to completion. Payload carries the verdict, not raw output.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'context.item.injected': {
    definition: 'A context item (e.g. user correction) entered the episode. Kind only, never content.',
    privacy_class: 'sensitive',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'decision.made': {
    definition: 'An optimization or routing decision was recorded with experiment provenance.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'telemetry.dropped': {
    definition: 'Telemetry records were dropped or sampled. Payload carries reason_code and count.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'telemetry.recovered': {
    definition: 'Previously incomplete telemetry recovered (e.g. partial tail repaired).',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
  'telemetry.redacted': {
    definition: 'A record or field was redacted before persistence. Payload carries the field path.',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: V1,
  },
});

// Error/wait/reason vocabulary: codes + definitions, no free-text grouping.
// Used by payload.error_code, payload.reason_code and payload.wait_code.
export const REASON_CODES = Object.freeze({
  TOOL_TIMEOUT: {
    definition: 'A tool or model call exceeded its deadline.',
    introduced_version: V1,
  },
  AUTH_FAILED: {
    definition: 'Authentication or authorization was rejected by the provider.',
    introduced_version: V1,
  },
  RATE_LIMITED: {
    definition: 'The provider or host throttled the request.',
    introduced_version: V1,
  },
  MODEL_ERROR: {
    definition: 'The model endpoint returned an error response.',
    introduced_version: V1,
  },
  NETWORK_ERROR: {
    definition: 'A transport-level failure prevented the call.',
    introduced_version: V1,
  },
  QUEUE_OVERFLOW: {
    definition: 'The emit queue exceeded its bound; records were dropped.',
    introduced_version: V1,
  },
  SAMPLED_OUT: {
    definition: 'The record was excluded by the configured sampling policy.',
    introduced_version: V1,
  },
  HOST_BLIND: {
    definition: 'The host does not expose the field; value stays explicitly unknown.',
    introduced_version: V1,
  },
  FLUSH_FAILED: {
    definition: 'A recorder flush could not persist its batch; user task unaffected.',
    introduced_version: V1,
  },
  DISK_FULL: {
    definition: 'The storage volume rejected a write for lack of space.',
    introduced_version: V1,
  },
  PERMISSION_DENIED: {
    definition: 'The filesystem or OS denied the operation.',
    introduced_version: V1,
  },
  SCHEMA_MISMATCH: {
    definition: 'A record or bundle failed schema validation.',
    introduced_version: V1,
  },
  CHECKSUM_MISMATCH: {
    definition: 'A segment or bundle digest did not match its manifest.',
    introduced_version: V1,
  },
  PARTIAL_TAIL: {
    definition: 'A segment ended mid-record; the tail was truncated on recovery.',
    introduced_version: V1,
  },
  ROTATED: {
    definition: 'A segment was rotated out by retention or cap policy.',
    introduced_version: V1,
  },
  REDACTED_FIELD: {
    definition: 'A payload field was removed by the privacy gate before persistence.',
    introduced_version: V1,
  },
  USER_CANCELLED: {
    definition: 'The user aborted the operation.',
    introduced_version: V1,
  },
  GATE_BLOCKED: {
    definition: 'A completion or security gate stopped the execution.',
    introduced_version: V1,
  },
  WAITING_ON_TOOL: {
    definition: 'The span is waiting on a tool result.',
    introduced_version: V1,
  },
  WAITING_ON_MODEL: {
    definition: 'The span is waiting on a model response.',
    introduced_version: V1,
  },
  WAITING_ON_USER: {
    definition: 'The span is waiting on user input.',
    introduced_version: V1,
  },
});

// Guard: registry privacy classes must stay inside the frozen vocabulary.
for (const [name, entry] of Object.entries(SEMANTIC_REGISTRY)) {
  if (!PRIVACY_CLASSES.includes(entry.privacy_class)) {
    throw new Error(`semantic registry entry ${name} has unknown privacy_class ${entry.privacy_class}`);
  }
}
