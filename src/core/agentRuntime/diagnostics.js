/**
 * agentRuntime/diagnostics.js — decision-first-runtime G7 (DR-10),
 * explainable trace/replay readers (SPEC §2 G7-FR01/02, §4, §5, §7).
 *
 * Two pure readers over the operation journal:
 *   renderOperationTimeline → deterministic frozen SanitizedTimeline
 *   replayOperation         → read-only frozen ReplayResult
 *
 * Privacy contract (SPEC §5): `summary` strings are assembled from the
 * eventType plus a whitelist of enumerated code/state fields — raw
 * `safePayload` text is NEVER copied into output. Values must match a
 * bounded code pattern; anything else is dropped silently.
 *
 * Read-only guarantee: this module performs no writes, spawns, signals,
 * or enqueues. Journal + contract are the only inputs. It performs no
 * config reads (same convention as eventStore.js).
 *
 * DF2-FR07 (TASK-008): this module is ALSO the diagnostics-side emit
 * surface — `emitModelAttempt` and `emitVerificationCompleted` turn a
 * finished model attempt / verification gate outcome into canonical
 * recorder records parented onto the caller's run span ctx. Emit helpers
 * are synchronous, never throw, and never write to journals — the
 * read-only contract above still holds for the two readers.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  CONTRACT_VERSION,
  OPERATION_STATES,
  isTerminal,
  validateTransition,
} from './contract.js';
import { readJournal, EventStoreError } from './eventStore.js';
import { makeSpanContext, emitSpanRecord, typedResource, registryCode } from './telemetry.js';

export class DiagnosticsError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'DiagnosticsError';
    this.code = code;
  }
}

const JOURNAL_DIR = 'events';
const STATE_SET = new Set(OPERATION_STATES);

const journalPath = (dir, operationId) =>
  path.join(dir, JOURNAL_DIR, `${operationId}.jsonl`);

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** Bounded code pattern — states, codes, digests only; never free text. */
const CODE_RE = /^[a-z0-9_.:-]{1,64}$/;

/** Whitelisted safePayload fields whose values are enumerated codes. */
const CODE_FIELDS = Object.freeze(['code', 'reason', 'status', 'kind', 'attempt']);
const NUMERIC_FIELDS = Object.freeze(['seq', 'step', 'attempt', 'count', 'durationMs']);

function codeValue(v) {
  return typeof v === 'string' && CODE_RE.test(v) ? v : null;
}

/**
 * Build a sanitized summary from eventType + enumerated code fields only.
 * `from`/`to` are emitted only when they are known contract states.
 */
function summarize(event) {
  const parts = [event.eventType];
  const p = event.safePayload;
  if (p !== null && typeof p === 'object' && !Array.isArray(p)) {
    for (const f of ['from', 'to']) {
      if (STATE_SET.has(p[f])) parts.push(`${f}=${p[f]}`);
    }
    for (const f of CODE_FIELDS) {
      const v = codeValue(p[f]);
      if (v !== null) parts.push(`${f}=${v}`);
    }
    for (const f of NUMERIC_FIELDS) {
      if (Number.isFinite(p[f]) && !['from', 'to'].includes(f) && !CODE_FIELDS.includes(f)) {
        parts.push(`${f}=${p[f]}`);
      }
    }
  }
  return parts.join(' ');
}

/**
 * Read + validate the journal; throws DiagnosticsError('journal_missing')
 * when absent and detects the truncated-tail flag the reader discards.
 */
async function loadJournal(dir, operationId) {
  const file = journalPath(dir, operationId);
  if (!(await pathExists(file))) {
    throw new DiagnosticsError('journal_missing', `no journal for ${operationId}`);
  }
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new DiagnosticsError('journal_missing', `no journal for ${operationId}`);
    }
    throw new DiagnosticsError('journal_unreadable', err && err.code ? err.code : 'read_failed');
  }
  const truncatedTail = !raw.endsWith('\n');
  const events = [];
  try {
    for await (const e of readJournal(dir, operationId)) events.push(e);
  } catch (err) {
    if (err instanceof EventStoreError) {
      throw new DiagnosticsError('malformed_event', err.code);
    }
    if (err && err.code === 'ENOENT') {
      // file raced away after the guarded pre-read — same contract as :102
      throw new DiagnosticsError('journal_missing', `no journal for ${operationId}`);
    }
    if (err && typeof err.code === 'string' && err.code !== '') {
      // fs failure inside readJournal's own readFile (e.g. EACCES/EIO) —
      // the DiagnosticsError contract covers the whole loadJournal surface
      throw new DiagnosticsError('journal_unreadable', err.code);
    }
    throw err;
  }
  for (const e of events) {
    if (e.contractVersion !== CONTRACT_VERSION) {
      throw new DiagnosticsError(
        'unsupported_contract_version',
        `event seq ${e.seq} contractVersion ${e.contractVersion}`,
      );
    }
  }
  return { events, truncatedTail };
}

const gap = (seq, code, detail) => Object.freeze({ seq, code, detail });

/**
 * Fold transition events through validateTransition. Returns
 * { derivedState, lastSeq, gaps, boundarySeq } — folding stops at the
 * first replay boundary; events after it are recorded as gaps, never
 * used to infer state (SPEC §7).
 */
function foldTransitions(events) {
  const gaps = [];
  let state = null;
  let lastSeq = 0;
  let boundarySeq = null;

  for (const e of events) {
    lastSeq = e.seq;
    if (/^(model\.|tool\.)/.test(e.eventType)) {
      gaps.push(gap(e.seq, 'external_input', `${e.eventType} output is nondeterministic; not re-derived`));
      continue;
    }
    if (boundarySeq !== null) {
      // everything past the boundary is display-only, never inferred
      if (e.eventType === 'operation.transition') {
        gaps.push(gap(e.seq, 'replay_boundary', 'transition after recovery boundary ignored'));
      }
      continue;
    }
    if (e.eventType !== 'operation.transition') continue;
    const to = e.safePayload?.to;
    if (!STATE_SET.has(to)) {
      gaps.push(gap(e.seq, 'replay_boundary', 'transition missing target state'));
      boundarySeq = e.seq;
      continue;
    }
    const prev = state === null ? (STATE_SET.has(e.safePayload?.from) ? e.safePayload.from : 'queued') : state;
    const ctx = { fencingEpoch: Number.isInteger(e.safePayload?.fencingEpoch) ? e.safePayload.fencingEpoch : e.seq };
    const v = validateTransition(prev, to, ctx);
    if (!v.ok) {
      gaps.push(gap(e.seq, 'replay_boundary', `transition ${prev}→${to} rejected: ${v.code}`));
      boundarySeq = e.seq;
      continue;
    }
    state = to;
    if (to === 'recovery_required') {
      gaps.push(gap(e.seq, 'recovery_boundary', 'recovery_required is never resolved by replay alone'));
      boundarySeq = e.seq;
    }
  }
  return { derivedState: state, lastSeq, gaps, boundarySeq };
}

function classifyReplayable(derivedState, gaps, events) {
  if (derivedState === null) {
    return events.length === 0 ? 'none' : 'partial'; // start_unconfirmed window
  }
  if (isTerminal(derivedState) && gaps.length === 0) return 'full';
  return 'partial';
}

/**
 * G7-FR01 — deterministic frozen SanitizedTimeline.
 *
 * @param {string} dir store root
 * @param {string} operationId
 * @returns {Promise<object>} SanitizedTimeline (SPEC §4)
 */
export async function renderOperationTimeline(dir, operationId, _opts = {}) {
  const { events, truncatedTail } = await loadJournal(dir, operationId);
  const steps = events.map((e) => Object.freeze({
    seq: e.seq,
    eventType: e.eventType,
    observedAt: e.observedAt,
    summary: summarize(e),
    artifactRefs: Object.freeze(
      (Array.isArray(e.artifactRefs) ? e.artifactRefs : []).filter((r) => typeof r === 'string'),
    ),
  }));
  const { derivedState, gaps } = foldTransitions(events);
  return Object.freeze({
    version: 1,
    operationId,
    steps: Object.freeze(steps),
    terminalState: isTerminal(derivedState) ? derivedState : null,
    journalTruncated: truncatedTail,
    gaps: Object.freeze(gaps),
  });
}

/**
 * G7-FR02 — read-only logical replay. MUST NOT spawn, signal, write, or
 * enqueue; the returned frozen object is the only output (SPEC §7).
 *
 * @param {string} dir store root
 * @param {string} operationId
 * @returns {Promise<object>} ReplayResult (SPEC §4)
 */
export async function replayOperation(dir, operationId, _opts = {}) {
  const { events } = await loadJournal(dir, operationId);
  const { derivedState, lastSeq, gaps } = foldTransitions(events);
  const replayable = classifyReplayable(derivedState, gaps, events);
  return Object.freeze({
    version: 1,
    operationId,
    derivedState: derivedState ?? 'unknown',
    lastSeq,
    replayable,
    gaps: Object.freeze(gaps),
  });
}

// --- DF2-FR07: model.* / verification.completed emit helpers ---------------
// The emit surface lives here (not on the read path): callers that own a
// model attempt or a verification gate call these with the run's span ctx
// (from supervisor.start().telemetry or a parent's ctx) so every record
// lands on the run's trace_id with a resolvable parent_span_id.
// DF-FR08 resource honesty is enforced by typedResource — absent usage
// is {value:null, source:'UNKNOWN'} + telemetry_complete:false, never 0.

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeDurationMs(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.max(value, 1e-6)
    : null;
}

/**
 * Emit a `model.started` + `model.completed`/`model.failed` span pair for
 * one model attempt. `ctx` is the parent (run) span ctx — the attempt
 * span is a child of it. Returns the child ctx; null when ctx missing.
 *
 * @param {object} recorder live recorder (emit only — never flushed here)
 * @param {object} args
 * @param {object} args.ctx parent span ctx {trace_id, span_id, execution_id, agent_id?, nowNs?}
 * @param {boolean} [args.ok=true] whether the attempt succeeded
 * @param {number} [args.durationMs] caller-measured attempt duration (ms)
 * @param {number} [args.attemptIndex] 1-based attempt index (retries >1)
 * @param {{value:number|null, source:string}} [args.resource] DF-FR08 usage
 * @param {string} [args.errorCode] registry reason code for failures
 */
export function emitModelAttempt(recorder, {
  ctx,
  ok = true,
  durationMs: duration,
  attemptIndex,
  resource,
  errorCode,
} = {}) {
  if (recorder == null || typeof recorder.emit !== 'function' || !isPlainObject(ctx)) {
    return null;
  }
  const telemetry = { recorder };
  const span = makeSpanContext(ctx);
  const payload = { operation: 'model' };
  if (Number.isInteger(attemptIndex)) payload.attempt_index = attemptIndex;
  emitSpanRecord(telemetry, span, 'model.started', payload);
  const end = { ...payload };
  const measured = safeDurationMs(duration);
  if (measured !== null) end.duration_ms = measured;
  const typed = typedResource(resource);
  end.resource = typed.resource;
  end.telemetry_complete = typed.complete;
  if (ok !== true) end.error_code = registryCode(errorCode);
  emitSpanRecord(telemetry, span, ok === true ? 'model.completed' : 'model.failed', end);
  return span;
}

/**
 * Emit `verification.completed` for a verification gate that ran to a
 * verdict — outcome is the gate's typed verdict string (never raw
 * output), reason_code only from the frozen registry.
 *
 * @param {object} recorder
 * @param {object} args
 * @param {object} args.ctx parent span ctx
 * @param {string} args.outcome verdict code ('passed'|'failed'|'indeterminate'|gate verdict)
 * @param {number} [args.durationMs] gate duration in ms when measured
 * @param {string} [args.reasonCode] registry code explaining the outcome
 * @param {number} [args.attempt] verification attempt count
 */
export function emitVerificationCompleted(recorder, {
  ctx,
  outcome,
  durationMs: duration,
  reasonCode,
  attempt,
} = {}) {
  if (recorder == null || typeof recorder.emit !== 'function' || !isPlainObject(ctx)) {
    return null;
  }
  const telemetry = { recorder };
  const span = makeSpanContext(ctx);
  const payload = {
    operation: 'verification',
    outcome: typeof outcome === 'string' && outcome.length > 0 ? outcome : 'unknown',
  };
  const measured = safeDurationMs(duration);
  if (measured !== null) payload.duration_ms = measured;
  if (reasonCode != null) payload.reason_code = registryCode(reasonCode);
  if (Number.isInteger(attempt)) payload.attempt = attempt;
  emitSpanRecord(telemetry, span, 'verification.completed', payload);
  return span;
}
