/**
 * agentRuntime/telemetry.js (TASK-008, SPEC §5 DF2-FR07, DF-FR08) —
 * span-context plumbing for live agentRuntime telemetry.
 *
 *   resolveTelemetry({ recorder, config, env }) → ctx | null
 *   makeSpanContext(ctx, parentSpan) → child ctx
 *   emitSpanRecord(telemetry, ctx, semanticName, payload) → EmitResult
 *   durationMs(startNs, nowNs) → positive ms | null
 *   projectRootFromRuntimeDir(runtimeDir) → projectRoot | null
 *   buildTraceExcerpt(records, opts) → {entries, gaps, stats} (V-06)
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
import { validateSemanticRecord } from '../observability/schema/validate.js';
import { sanitizeForSupport } from '../observability/privacy/sanitizeForSupport.js';
import { MAX_SUPPORT_STRING_CHARS } from '../observability/privacy/allowlist.js';
import { redactString } from '../observability/privacy/redaction.js';
import { scanText } from '../sensitiveValueScanner.js';
import { resolveConfigStage } from '../runtimeConfig.js';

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

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
    // TASK-C89-002 (SPEC §11): subagentOrchestrator.telemetry is opt-in —
    // 'off' or absent means recordSubagentUsage is a typed no-op and the
    // emit path is never touched, preserving route/prompt/Stop parity.
    subagentTelemetryStage: resolveConfigStage(config, 'subagentOrchestrator.telemetry.stage'),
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
  if (telemetry == null || ctx == null || typeof telemetry.recorder?.emit !== 'function') {
    return { status: 'dropped', reason: 'recorder-disabled' };
  }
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
  return isNonEmptyString(code) && Object.hasOwn(REASON_CODES, code) ? code : 'HOST_BLIND';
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

// --- TASK-C89-002 subagent usage provenance (SPEC §3 FR-01, §11) -----------
// `recordSubagentUsage` is observation-only: it emits one 'subagent.usage'
// span record describing a child run's prompt composition and usage
// provenance. It never fabricates: bytes are locally measured facts,
// tokens are deterministic ESTIMATED unless a caller types them, provider
// usage survives only via typedResource's PROVIDER rule, and unknown
// lineage/usage stays UNKNOWN/null — never 0, never a guessed id.
// The emit is gated on subagentOrchestrator.telemetry.stage (off = the
// lane never touches the recorder — zero-cost typed drop).

/** Deterministic token estimate: ceil(bytes / 4), the repo's TOKEN_CHAR_RATIO
 *  convention (codeintel/compiler.js). Always labeled ESTIMATED. */
export function estimateSubagentTokens(bytes) {
  return Number.isFinite(bytes) && bytes >= 0 ? Math.ceil(bytes / 4) : null;
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

// Normalize one prompt component into a content-free metadata row:
// {ref, fingerprint, bytes, tokens{value,source}, count}. `text` is hashed
// and measured, then discarded — raw prompt bodies never enter the payload.
function componentRow(component) {
  if (!isPlainObject(component)) return null;
  const ref = isNonEmptyString(component.ref)
    ? component.ref
    : `sha256:component-${sha256Hex(JSON.stringify(component)).slice(0, 16)}`;
  const text = typeof component.text === 'string' ? component.text : null;
  const bytes = Number.isFinite(component.bytes) && component.bytes >= 0
    ? component.bytes
    : (text !== null ? Buffer.byteLength(text, 'utf8') : null);
  // The fingerprint binds ref + content so a re-read of the same bytes
  // dedupes while an edited same-path file cannot pretend to be the same
  // component. Content hash covers text; absent text it covers bytes only.
  const contentKey = text !== null ? `text:${sha256Hex(text)}` : `bytes:${bytes}`;
  const fingerprint = `sha256:${sha256Hex(`${ref}\n${contentKey}`).slice(0, 24)}`;
  let tokens;
  if (component.tokens !== undefined) {
    tokens = typedResource(component.tokens).resource;
  } else if (bytes !== null) {
    tokens = { value: estimateSubagentTokens(bytes), source: 'ESTIMATED' };
  } else {
    tokens = { value: null, source: 'UNKNOWN' };
  }
  return { ref, fingerprint, bytes, tokens, count: 1 };
}

// Exact dedupe by fingerprint (SPEC §3: exact dedupe only; semantic pruning
// is deferred). A repeated identical read increments `count` once per extra
// occurrence and keeps a single row.
function dedupeComponents(components) {
  const rows = [];
  const byFingerprint = new Map();
  for (const raw of Array.isArray(components) ? components : []) {
    const row = componentRow(raw);
    if (row === null) continue;
    const seen = byFingerprint.get(row.fingerprint);
    if (seen) {
      seen.count += 1;
      continue;
    }
    byFingerprint.set(row.fingerprint, row);
    rows.push(row);
  }
  return rows;
}

/**
 * Emit one 'subagent.usage' provenance record for a child run.
 *
 *   recordSubagentUsage(telemetry, ctx, {components, parentRunId, usage})
 *     → recorder emit result ({status:'accepted'|...}) or a typed drop.
 *
 * `ctx` should come from makeSpanContext(parent) when the parent span was
 * observed — that is what links child lineage; a fabricated parent id is
 * never synthesized. `parentRunId` is the caller's observed parent run
 * identifier (execution_ref family); absent → parent_run_ref: null.
 *
 * Stage gate: subagentOrchestrator.telemetry.stage must resolve to
 * shadow/canary/default; 'off'/absent/garbage returns
 * {status:'dropped',reason:'stage_off'} without touching the recorder.
 */
export function recordSubagentUsage(telemetry, ctx, { components, parentRunId, usage } = {}) {
  if (telemetry == null) {
    return { status: 'dropped', reason: 'recorder-disabled' };
  }
  if ((telemetry.subagentTelemetryStage ?? 'off') === 'off') {
    return { status: 'dropped', reason: 'stage_off' };
  }
  const rows = dedupeComponents(components);
  const instanceCount = rows.reduce((n, row) => n + row.count, 0);
  // Aggregate token estimate is ESTIMATED only when every component's
  // estimate is numeric; a single unknown component keeps the aggregate
  // honestly UNKNOWN rather than silently summing a partial.
  const tokens = rows.length > 0 && rows.every((row) => typeof row.tokens.value === 'number')
    ? {
        value: rows.reduce((n, row) => n + row.tokens.value * row.count, 0),
        source: 'ESTIMATED',
      }
    : { value: null, source: 'UNKNOWN' };
  const { resource, complete } = typedResource(usage);
  return emitSpanRecord(telemetry, ctx, 'subagent.usage', {
    kind: 'child-run',
    parent_run_ref: isNonEmptyString(parentRunId) ? parentRunId : null,
    components: rows,
    count: instanceCount,
    tokens,
    resource,
    telemetry_complete: complete,
  });
}

// --- V-06 trace excerpt for support bundles --------------------------------
// `buildTraceExcerpt` is the read-side counterpart of emitSpanRecord: it
// turns recorder-fed SemanticRecords into bounded, sanitized trace lines
// for a support bundle. Every record passes validateSemanticRecord AND
// the independent sanitizeForSupport second gate; survivors keep only
// allowlisted envelope/payload fields, strings pass redactString, and
// caller-supplied pseudonyms replace raw ids. Non-conforming records are
// reported as typed gap entries — never silently smuggled, never thrown.

const TRACE_ID_FIELDS = Object.freeze([
  'record_id', 'trace_id', 'span_id', 'parent_span_id',
  'execution_id', 'session_id', 'project_ref', 'boot_id', 'writer_id',
]);

const TRACE_ENVELOPE_KEEP = new Set([
  'record_type', 'semantic_name', 'schema_version', 'record_id', 'trace_id',
  'span_id', 'parent_span_id', 'execution_id', 'session_id', 'project_ref',
  'boot_id', 'writer_id', 'sequence', 'wall_time_utc', 'monotonic_ns',
  'importance', 'privacy_class', 'redaction_version', 'sampling',
]);

/**
 * Build a sanitized trace excerpt from SemanticRecords. Never throws.
 *
 * Every record passes the FULL two-gate chain — validateSemanticRecord
 * then the independent sanitizeForSupport default-deny gate — so a
 * survivor's payload is already allowlist-clean (codes, counts, timings
 * only). The excerpt keeps only the envelope fields named in
 * TRACE_ENVELOPE_KEEP, re-passes strings through redactString, and
 * substitutes caller-supplied pseudonyms for raw ids. Rejects land as
 * typed gap entries — never silently smuggled, never thrown.
 *
 * @param {unknown} records array of records (non-array → 'trace_unavailable')
 * @param {object} [opts]
 * @param {number} [opts.maxRecords=256] entry cap (gaps share the budget)
 * @param {(value:string)=>{hasSecret:boolean}} [opts.scanner] defaults scanText
 * @param {(value:string,kind:string)=>string} [opts.pseudonymize] id rewrite
 * @returns {{ entries: Array, gaps: Array, stats: {in:number, kept:number,
 *   rejected:number, truncated:number} }}
 */

export function buildTraceExcerpt(records, opts = {}) {
  const maxRecords = Number.isInteger(opts.maxRecords) ? Math.max(0, opts.maxRecords) : 256;
  const scanner = typeof opts.scanner === 'function' ? opts.scanner : scanText;
  const pseudonymize = typeof opts.pseudonymize === 'function' ? opts.pseudonymize : null;
  const local = { scanner, maxChars: MAX_SUPPORT_STRING_CHARS };

  const entries = [];
  const gaps = [];
  const stats = { in: 0, kept: 0, rejected: 0, truncated: 0 };

  if (!Array.isArray(records)) {
    gaps.push({ index: 0, code: 'trace_unavailable' });
    return { entries, gaps, stats };
  }

  for (const record of records) {
    stats.in += 1;
    if (entries.length + gaps.length >= maxRecords) {
      stats.truncated += 1;
      continue;
    }
    const index = stats.in - 1;
    if (!isPlainObject(record)) {
      stats.rejected += 1;
      gaps.push({ index, code: 'record_not_object' });
      continue;
    }
    const valid = validateSemanticRecord(record);
    if (!valid.ok) {
      stats.rejected += 1;
      gaps.push({ index, code: 'schema_rejected' });
      continue;
    }
    const gate = sanitizeForSupport(record, { scanner });
    if (!gate.ok) {
      stats.rejected += 1;
      gaps.push({ index, code: 'support_gate_rejected' });
      continue;
    }

    const out = {};
    for (const key of Object.keys(gate.record)) {
      if (!TRACE_ENVELOPE_KEEP.has(key)) continue;
      const value = gate.record[key];
      if (key === 'sampling') {
        const s = isPlainObject(value) ? value : {};
        out.sampling = {
          policy_version: typeof s.policy_version === 'string'
            ? redactString(s.policy_version, local) : null,
          rate: typeof s.rate === 'number' && Number.isFinite(s.rate) ? s.rate : null,
        };
        continue;
      }
      if (TRACE_ID_FIELDS.includes(key) && typeof value === 'string') {
        out[key] = pseudonymize ? pseudonymize(value, key) : redactString(value, local);
        continue;
      }
      if (typeof value === 'string') {
        out[key] = redactString(value, local);
        continue;
      }
      out[key] = value;
    }
    // The gate already allowlist-pruned the payload — copy it verbatim.
    out.payload = gate.record.payload;

    entries.push(out);
    stats.kept += 1;
  }
  return { entries, gaps, stats };
}
