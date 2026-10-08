/**
 * allowlist.js (TASK-004, SPEC §5 DF-FR06 / §8)
 *
 * Canonical privacy-gate constants for the observability pipeline. The
 * allowlist — not the secret scanner — is the persistence boundary: only
 * fields named here may appear on a record that reaches disk, and only
 * ALLOWED_SUPPORT_PAYLOAD_FIELDS may appear in a record projected to the
 * user-facing support view.
 *
 * Bump REDACTION_VERSION whenever the allowlist, deny list, caps, or
 * redaction rules change so downstream readers can detect stale records.
 */

export const REDACTION_VERSION = 'df-redact-7';

/**
 * Envelope fields permitted on a persisted record (DF-FR01) plus the
 * redaction stamp this module adds. Anything else is dropped by
 * sanitizeObserved and rejected by sanitizeForSupport.
 */
export const ALLOWED_FIELDS = new Set([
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
  'payload',
  'origin',
  'redaction_version',
  // DF2-FR01 v1.1 additive envelope fields: multi-agent correlation ids and
  // the recorder's sampling policy stamp — additive, never required.
  'agent_id',
  'project_instance_id',
  'sampling',
]);

/**
 * Payload keys whose values are free-form content by definition and are
 * never persisted in any form — user-entered feedback is excluded by
 * default per SPEC §14/planner note, and raw prompts/commands/output are
 * content, not metadata. Dropped silently by sanitizeObserved.
 */
export const DENIED_PAYLOAD_FIELDS = new Set([
  'error_detail',
  'feedback',
  'comment',
  'note_text',
  'prompt',
  'prompt_text',
  'system_prompt',
  'messages',
  'command',
  'cmd',
  'argv',
  'stdin',
  'stdout',
  'stderr',
  'output',
  'raw_output',
  'body',
  'request_body',
  'response_body',
  'content',
  'text',
  'diff',
  'patch',
  'snippet',
  'env',
  'dotenv',
  'secret',
  'token',
  'api_key',
  'apikey',
  'password',
  'passwd',
  'credential',
  'credentials',
  'auth',
  'authorization',
  'cookie',
  'cookies',
  'session_token',
  'private_key',
  'email',
  'username',
  'hostname',
  'host',
  'ip',
  'ip_address',
  'url',
  'uri',
  'path',
  'file_path',
  'filepath',
  'abs_path',
  'cwd',
  'home',
  'home_dir',
  'stack',
  'stack_trace',
  'traceback',
]);

/**
 * Payload keys permitted in the support projection — the second,
 * independent, default-deny boundary. Deliberately narrower than "anything
 * the observed gate kept": codes, counts, timings, statuses, and typed
 * resource usage only. Applied recursively to every nested object.
 */
export const ALLOWED_SUPPORT_PAYLOAD_FIELDS = new Set([
  'operation',
  'status',
  'outcome',
  'phase',
  'stage',
  'kind',
  'type',
  'name',
  'tool_name',
  'error_code',
  'reason_code',
  'wait_code',
  'exit_code',
  'signal',
  'attempt',
  'attempt_index',
  'retry_count',
  'duration_ms',
  'elapsed_ms',
  'latency_ms',
  'queue_ms',
  'sequence',
  'count',
  'total',
  'dropped',
  'dropped_count',
  'sampled',
  'truncated',
  'cache',
  'hit',
  'miss',
  'resource',
  'value',
  'unit',
  'source',
  'confidence',
  'schema_version',
  'metric_version',
  'fingerprint',
  'p50',
  'p95',
  'p99',
  'min',
  'mean',
  // DF2-FR01 v1.1: metadata-only payload keys for the new semantic names —
  // counts, kinds, opaque refs, verdict, detector, evidence_refs, crash
  // codes/digest, and the sampling stamp shape. Never content fields.
  'item_count',
  'ref',
  'trace_ref',
  'execution_ref',
  'verdict',
  'detector',
  'evidence_refs',
  'cohort_key',
  'codes',
  'digest',
  'policy_version',
  'rate',
  // TASK-C89-002 (SPEC §3 FR-01): subagent.usage provenance payload — the
  // fingerprint-deduped component rows, measured byte counts, typed token
  // estimates, the observed parent run ref and the telemetry-completeness
  // marker. Metadata only; component text itself is never emitted.
  'components',
  'bytes',
  'tokens',
  'parent_run_ref',
  'telemetry_complete',
  // C98 FR-03 (TASK-C98-003): model token usage provenance — the closed
  // usage_categories map and its five category keys. Counts and source tags
  // only, never content.
  'usage_categories',
  'fresh_input_tokens',
  'cache_read_tokens',
  'cache_write_tokens',
  'output_tokens',
  'reasoning_tokens',
]);

// --- size caps (prototype defaults per SPEC §14; freeze after measurement) ---

/** Max serialized bytes for a sanitized record; larger records are rejected. */
export const MAX_RECORD_BYTES = 64 * 1024;

/** Max characters kept per string value; longer strings are truncated. */
export const MAX_STRING_CHARS = 8 * 1024;

/** Max serialized bytes for a record admitted to the support view. */
export const MAX_SUPPORT_RECORD_BYTES = 16 * 1024;

/** Max characters per string value in the support view. */
export const MAX_SUPPORT_STRING_CHARS = 1024;

/** Max keys kept per object at any depth. */
export const MAX_OBJECT_KEYS = 64;

/** Max items kept per array. */
export const MAX_ARRAY_ITEMS = 128;

/** Max nesting depth; deeper values are dropped. */
export const MAX_DEPTH = 8;
