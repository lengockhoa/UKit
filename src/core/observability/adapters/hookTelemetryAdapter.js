// hookTelemetryAdapter.js (TASK-001, SPEC §2 G2-FR02/FR05, DF-FR08) — the
// minimal observer seam over existing hook latency telemetry. Rows are
// produced today by `template_project/.claude/ukit/runtime/hook-telemetry.mjs`
// (`buildTimingRow`, TELEMETRY_VERSION 1) and by `hook-chain-runner.mjs`.
// This adapter is a PURE, read-only transform: it never reads files, never
// mutates the owner event, and never wires hooks itself — callers pass one
// row through and receive a sanitized SemanticRecord (or null) to feed
// `recorder.emit()` inside the hook deadline.
//
//   adaptHookTelemetryEvent(event, ctx?) → SemanticRecord | null
//
// Only allowlisted metadata crosses the seam: hook identity (event, hook
// path, tool name), outcome, and measured timings. tool_use_id, session ids,
// payload bodies, and any field outside the support allowlist never reach a
// record.
//
// DF-FR08: hook rows carry no host usage, so `payload.resource` is always
// `{ value: null, source: 'UNKNOWN' }` — unknown is never 0, never invented.
// An unmeasurable elapsed window (`elapsedMs: null`) stays `duration_ms:
// null` and marks `telemetry_complete: false`; the optional stage split maps
// to `queue_ms` only when the owner actually measured it.

import {
  isPlainObject,
  asString,
  asIsoTime,
  createAdapterContext,
  emitRecord,
} from './common.js';

const TELEMETRY_ROW_VERSION = 1;

// Owner outcome vocabulary that means the hook run did not complete
// successfully. Everything else (ok, allow, pass, skip, ...) is a completed
// invocation — the raw outcome string still travels in payload.outcome.
const FAILED_OUTCOMES = new Set([
  'error',
  'fail',
  'failed',
  'timeout',
  'deny',
  'denied',
  'block',
  'blocked',
  'crash',
  'killed',
  // hook-chain-runner taxonomy
  'exit-code',
  'signal',
  'output-overflow',
  'budget-exhausted',
  'spawn-unavailable',
]);

function finiteMs(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function adaptHookTelemetryEvent(event, ctx) {
  if (!isPlainObject(event)) return null;
  // Version gate: rows from a newer owner format are unallowlisted input —
  // adapting them would guess at field meanings, so they never persist.
  if (event.v !== TELEMETRY_ROW_VERSION) return null;

  const hook = asString(event.hook);
  const hookEvent = asString(event.hookEvent ?? event.event);
  const toolName = asString(event.toolName ?? event.tool);
  // A row that names nothing observable (no hook, event, or tool) carries no
  // safe provenance — drop it rather than emit an anonymous record.
  if (!hook && !hookEvent && !toolName) return null;

  const durationMs = finiteMs(event.elapsedMs);
  const stageMs = finiteMs(event.stageMs);
  const outcome = asString(event.outcome) ?? 'ok';

  const context = ctx && typeof ctx === 'object' && typeof ctx.now === 'function'
    ? ctx
    : createAdapterContext({ writerId: 'adapter-hook-telemetry' });

  const traceId = asString(event.traceId);
  const spanId = asString(event.spanId);
  const parentSpanId = asString(event.parentSpanId);
  const payload = {
    operation: hookEvent,
    name: hook,
    tool_name: toolName,
    outcome,
    duration_ms: durationMs,
    resource: { value: null, source: 'UNKNOWN' },
    telemetry_complete: durationMs !== null,
    ...(parentSpanId ? { parent_span: parentSpanId } : {}),
    ...(asString(event.goalId) ? { goal_id: asString(event.goalId) } : {}),
  };
  if (stageMs !== null) payload.queue_ms = stageMs;

  // V5-19: correlation ids stamped by the chain runner make hook records
  // traceable instead of `untraced`. Opaque bounded ids only (no session id).
  return emitRecord(context, {
    ...(traceId ? { trace_id: traceId } : {}),
    ...(spanId ? { span_id: spanId } : {}),
    semantic_name: FAILED_OUTCOMES.has(outcome.toLowerCase()) ? 'tool.failed' : 'tool.completed',
    wall_time_utc: asIsoTime(event.ts),
    payload,
  });
}
