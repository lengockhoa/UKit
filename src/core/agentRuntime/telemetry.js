/**
 * agentRuntime/telemetry.js (TASK-008, SPEC §5 DF2-FR07, DF-FR08) —
 * span-context plumbing for live agentRuntime telemetry.
 *
 *   resolveTelemetry({ recorder, config, env }) → ctx | null
 *   makeSpanContext(ctx, parentSpan) → child ctx
 *   emitSpanRecord(telemetry, ctx, semanticName, payload) → EmitResult
 *   durationMs(startNs, nowNs) → positive ms | null
 *   projectRootFromRuntimeDir(runtimeDir) → projectRoot | null
 *
 * Contracts:
 *   - Emission is fire-and-forget: every helper is synchronous, wraps
 *     recorder.emit in try/catch, and NEVER throws into task execution —
 *     a throwing recorder is a telemetry loss, not a runtime failure.
 *   - Span context is the run's wiring convention: {trace_id, span_id,
 *     parent_span_id, execution_id, agent_id?, nowNs}. A child ctx is
 *     made only from a real parent span — parent_span_id always resolves
 *     to a span emitted in the same trace (validator causality rule).
 *   - DF-FR08: model/tool end records carry typed resource provenance
 *     {value, source}; absent usage stays {value:null, source:'UNKNOWN'}
 *     with telemetry_complete:false — never 0, never fabricated.
 *   - agent_id (SPEC §14): UKIT_AGENT_ID env, else config.agent.id, else
 *     the field is ABSENT — never an empty string.
 *   - Stage 'off' is enforced inside recorder.emit per record; helpers
 *     never pre-judge the stage.
 */

import crypto from 'node:crypto';
import path from 'node:path';

import { getRecorder } from '../observability/emit/lifecycle.js';
import { RESOURCE_SOURCES } from '../observability/schema/constants.js';
import { REASON_CODES } from '../observability/schema/registry.js';

/** Monotonic nanoseconds — BigInt where available (process.hrtime). */
export function nowNs() {
  return typeof process.hrtime?.bigint === 'function'
    ? process.hrtime.bigint()
    : BigInt(Math.round(performance.now() * 1e6));
}

/**
 * Measured span duration in ms. Sub-millisecond spans still report a
 * positive duration — a closed span always took real time, so 0 would
 * read as "unmeasured" downstream (summary.js treats duration>0 as real).
 */
export function durationMs(startNs, endNs) {
  if (typeof startNs !== 'bigint' || typeof endNs !== 'bigint') return null;
  const delta = Number(endNs - startNs) / 1e6;
  if (!Number.isFinite(delta) || delta < 0) return null;
  return Math.max(delta, 1e-6);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * agent_id source (SPEC §14): UKIT_AGENT_ID env first, config.agent.id
 * second, absent otherwise. The field is omitted entirely — never ''.
 */
export function resolveAgentId({ config, env } = {}) {
  const source = env && typeof env === 'object' ? env : process.env;
  if (isNonEmptyString(source?.UKIT_AGENT_ID)) return source.UKIT_AGENT_ID;
  const fromConfig = config?.agent?.id;
  return isNonEmptyString(fromConfig) ? fromConfig : null;
}

/**
 * `.ukit/storage/agent-runtime[/...]` → project root. Returns null when
 * the layout does not match (tests, foreign dirs) — the caller then
 * relies on an explicit recorder instead of guessing a root.
 */
export function projectRootFromRuntimeDir(runtimeDir) {
  if (typeof runtimeDir !== 'string' || runtimeDir === '') return null;
  const resolved = path.resolve(runtimeDir);
  let dir = resolved;
  for (let i = 0; i < 8; i += 1) {
    if (path.basename(dir) === '.ukit') return path.dirname(dir);
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Build the telemetry lane for one supervisor/adapter site. Returns null
 * when there is no recorder — the lane is then a guaranteed no-op with
 * zero per-event cost (DF2-FR07 stage-off = zero records AND no emit
 * path work). `recorder` wins; otherwise getRecorder memoizes per root.
 */
export function resolveTelemetry({ recorder, projectRoot, config, env, clock } = {}) {
  const rec = recorder ?? (projectRoot ? getRecorder({ projectRoot, config }) : null);
  if (rec == null || typeof rec.emit !== 'function' || rec.disabled === true) return null;
  const agent_id = resolveAgentId({ config, env });
  return {
    recorder: rec,
    agent_id,
    nowNs: clock && typeof clock.nowNs === 'function' ? clock.nowNs.bind(clock) : nowNs,
  };
}

/** Root span context for one run — the trace_id owner. */
export function newRunContext(telemetry, { traceId } = {}) {
  const trace_id = isNonEmptyString(traceId)
    ? traceId
    : `trace-${crypto.randomUUID()}`;
  return {
    trace_id,
    span_id: `span-${crypto.randomUUID()}`,
    parent_span_id: null,
    execution_id: `exec-${crypto.randomUUID()}`,
    ...(telemetry.agent_id ? { agent_id: telemetry.agent_id } : {}),
    nowNs: telemetry.nowNs,
    start_ns: telemetry.nowNs(),
  };
}

/** Child ctx under a real parent span (tool/model/verification). */
export function makeSpanContext(parent) {
  return {
    trace_id: parent.trace_id,
    span_id: `span-${crypto.randomUUID()}`,
    parent_span_id: parent.span_id,
    execution_id: parent.execution_id,
    ...(parent.agent_id ? { agent_id: parent.agent_id } : {}),
    nowNs: parent.nowNs,
    start_ns: parent.nowNs ? parent.nowNs() : undefined,
  };
}

/**
 * Emit one span/event record. Envelope ids come from ctx verbatim; the
 * recorder fills record_id/sequence/timestamps and the registry privacy
 * floor. Never throws — a throwing recorder returns a typed drop.
 */
export function emitSpanRecord(telemetry, ctx, semanticName, payload) {
  try {
    return telemetry.recorder.emit({
      semantic_name: semanticName,
      trace_id: ctx.trace_id,
      span_id: ctx.span_id,
      parent_span_id: ctx.parent_span_id ?? null,
      execution_id: ctx.execution_id,
      ...(ctx.agent_id ? { agent_id: ctx.agent_id } : {}),
      payload: payload ?? {},
    });
  } catch {
    return { status: 'dropped', reason: 'emit-threw' };
  }
}

/**
 * Map a supervisor failure/cancel code onto the frozen REASON_CODES
 * vocabulary (task test 3: error_code is UPPER_SNAKE from the registry,
 * never free text). Unclassifiable causes stay HOST_BLIND — the honest
 * "we do not have a code" code — rather than a fabricated reason.
 */
export function reasonCodeForFailure({ exitCode, signal, code, errno, cancelReason } = {}) {
  if (errno === 'EACCES' || errno === 'EPERM') return 'PERMISSION_DENIED';
  if (errno === 'ENOSPC') return 'DISK_FULL';
  if (code === 'spawn_failed') return 'HOST_BLIND';
  if (code === 'launch_disabled') return 'GATE_BLOCKED';
  if (code === 'invalid_spec') return 'SCHEMA_MISMATCH';
  if (cancelReason === 'wall_timeout' || cancelReason === 'stalled' || code === 'wall_timeout') {
    return 'TOOL_TIMEOUT';
  }
  if (cancelReason != null || signal === 'SIGTERM' || signal === 'SIGKILL' || code === 'cancelled') {
    return 'USER_CANCELLED';
  }
  if (code === 'ENOSPC') return 'DISK_FULL';
  if (code === 'EACCES' || code === 'EPERM') return 'PERMISSION_DENIED';
  if (typeof exitCode === 'number' && exitCode !== 0) return 'HOST_BLIND';
  return 'HOST_BLIND';
}

/** Only registry-known codes may reach payload.error_code/reason_code. */
export function registryCode(code) {
  return isNonEmptyString(code) && REASON_CODES[code] ? code : 'HOST_BLIND';
}

/**
 * DF-FR08 typed resource provenance (routeAdapter parity):
 *   - caller-typed {value, source} with a real source → kept verbatim;
 *   - numeric value without a trustworthy source → ESTIMATED (a number
 *     exists, so UNKNOWN would be a lie; PROVIDER would claim an
 *     unobserved measurement);
 *   - no value → {value:null, source:'UNKNOWN'} — host-blind stays
 *     explicitly unknown, never 0.
 * Returns { resource, complete } — complete=false marks the record as
 * telemetry-blind for summarizeTrace.
 */
export function typedResource(resource) {
  const value = resource && typeof resource.value === 'number' && Number.isFinite(resource.value)
    ? resource.value
    : null;
  const source = resource && RESOURCE_SOURCES.includes(resource.source)
    ? resource.source
    : null;
  if (value === null) return { resource: { value: null, source: 'UNKNOWN' }, complete: false };
  if (source && source !== 'UNKNOWN') return { resource: { value, source }, complete: true };
  return { resource: { value, source: 'ESTIMATED' }, complete: true };
}
