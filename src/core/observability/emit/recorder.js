/**
 * recorder.js (TASK-007, SPEC §5 DF-FR04/DF-FR08, §8) — the single semantic
 * emission seam.
 *
 *   createRecorder({ root, config, queueSize?, writer?, clock? })
 *     → { emit, startSpan, endSpan, flush, health }
 *
 * Pipeline per emit(): stage gate → fill missing envelope fields →
 * validateSemanticRecord → sanitizeObserved → bounded in-memory queue.
 * Nothing reaches disk from emit(); flush() drains the queue through the
 * segment store's appendRecord (TASK-006) — the recorder composes the
 * writer, it never reimplements writes.
 *
 * Guarantees (DF-FR04):
 *   - emit() is synchronous, non-blocking, and never throws — every failure
 *     is a typed { status: 'dropped', reason } plus a health() counter.
 *   - The queue is bounded; at the bound the OLDEST queued record is
 *     evicted (dropped_oldest++) and emit reports { status: 'dropped',
 *     reason: 'queue-full' } so the caller sees the loss — the incoming
 *     record is still queued (flight-recorder policy: newest data wins).
 *   - flush({ deadlineMs }) races every write against the remaining
 *     deadline and returns 'partial' rather than overrunning; a writer
 *     failure returns a typed 'error' FlushResult and never fails the
 *     user task.
 *   - No LLM, no sync fs, no daemon. Stage is read live per emit, so
 *     config.observability.stage = 'off' is an immediate kill switch.
 *
 * DF-FR08: model.completed/model.failed records emitted without
 * payload.resource are stamped { value: null, source: 'UNKNOWN' } —
 * host-blind stays explicitly unknown, never 0, never invented.
 */

import crypto from 'node:crypto';

import { validateSemanticRecord } from '../schema/validate.js';
import { sanitizeObserved } from '../privacy/sanitizeObserved.js';
import { SEMANTIC_REGISTRY } from '../schema/registry.js';
import { SCHEMA_VERSION } from '../schema/constants.js';
import { appendRecord } from '../segments/retention.js';
import { resolveStage } from './config.js';

const DEFAULT_QUEUE_SIZE = 1024;
const SPAN_STATUSES = new Set(['completed', 'failed', 'blocked']);
// Semantic names whose payload carries typed resource usage (DF-FR08).
const RESOURCE_SEMANTICS = new Set(['model.completed', 'model.failed']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function defaultClock() {
  return {
    nowMs: () => Date.now(),
    nowNs: () => process.hrtime.bigint(),
    iso: () => new Date().toISOString(),
  };
}

export function createRecorder({ root, config, queueSize, writer, clock } = {}) {
  const bound = Number.isInteger(queueSize) && queueSize > 0 ? queueSize : DEFAULT_QUEUE_SIZE;
  const write = typeof writer === 'function' ? writer : (record) => appendRecord(root, record);
  const time = clock && typeof clock.nowNs === 'function' ? clock : defaultClock();

  const state = {
    queue: [],
    pumping: null,
    sequence: 0,
    boot_id: `boot-${crypto.randomUUID()}`,
    writer_id: `recorder-${crypto.randomUUID()}`,
    accepted: 0,
    written: 0,
    dropped_stage_off: 0,
    dropped_invalid: 0,
    dropped_sanitized: 0,
    dropped_oldest: 0,
    dropped_write: 0,
    write_failures: 0,
    invalid_spans: 0,
    last_error: null,
  };

  function fillEnvelope(record) {
    const out = { ...record };
    if (out.record_type === undefined || out.record_type === null) out.record_type = 'fact';
    if (out.schema_version === undefined || out.schema_version === null) {
      out.schema_version = SCHEMA_VERSION;
    }
    if (typeof out.record_id !== 'string' || out.record_id.length === 0) {
      out.record_id = `rec-${crypto.randomUUID()}`;
    }
    if (typeof out.boot_id !== 'string' || out.boot_id.length === 0) out.boot_id = state.boot_id;
    if (typeof out.writer_id !== 'string' || out.writer_id.length === 0) {
      out.writer_id = state.writer_id;
    }
    // The recorder owns sequence only when the caller did not supply one —
    // caller-provided (writer_id, sequence) pairs pass through untouched so
    // corpus/adapter records keep their identity.
    if (!Number.isInteger(out.sequence)) out.sequence = ++state.sequence;
    if (typeof out.wall_time_utc !== 'string') out.wall_time_utc = time.iso();
    if (out.monotonic_ns === undefined || out.monotonic_ns === null) {
      out.monotonic_ns = Number(time.nowNs());
    }
    if (typeof out.importance !== 'string') out.importance = 'normal';
    if (typeof out.privacy_class !== 'string') {
      const entry = SEMANTIC_REGISTRY[out.semantic_name];
      out.privacy_class = entry ? entry.privacy_class : 'internal';
    }
    if (isPlainObject(out.payload)) {
      out.payload = { ...out.payload };
      if (RESOURCE_SEMANTICS.has(out.semantic_name) && out.payload.resource === undefined) {
        out.payload.resource = { value: null, source: 'UNKNOWN' };
      }
    }
    return out;
  }

  function emit(record) {
    try {
      if (resolveStage(config) === 'off') {
        state.dropped_stage_off += 1;
        return { status: 'dropped', reason: 'stage-off' };
      }
      const candidate = isPlainObject(record) ? fillEnvelope(record) : record;
      const validation = validateSemanticRecord(candidate);
      if (!validation.ok) {
        state.dropped_invalid += 1;
        return { status: 'dropped', reason: 'invalid' };
      }
      const clean = sanitizeObserved(candidate);
      if (!clean.ok) {
        state.dropped_sanitized += 1;
        return { status: 'dropped', reason: 'sanitize-rejected' };
      }
      let evicted = false;
      if (state.queue.length >= bound) {
        state.queue.shift();
        state.dropped_oldest += 1;
        evicted = true;
      }
      state.queue.push(clean.record);
      state.accepted += 1;
      return evicted
        ? { status: 'dropped', reason: 'queue-full' }
        : { status: 'accepted' };
    } catch {
      state.dropped_invalid += 1;
      return { status: 'dropped', reason: 'recorder-error' };
    }
  }

  function startSpan(traceId, operation) {
    const trace_id = typeof traceId === 'string' && traceId.length > 0
      ? traceId
      : `trace-${crypto.randomUUID()}`;
    const span = {
      trace_id,
      span_id: `span-${crypto.randomUUID()}`,
      execution_id: `exec-${trace_id}`,
      operation: typeof operation === 'string' ? operation : 'task',
      start_ns: time.nowNs(),
      ended: false,
    };
    emit({
      semantic_name: 'execution.started',
      trace_id: span.trace_id,
      span_id: span.span_id,
      parent_span_id: null,
      execution_id: span.execution_id,
      payload: { operation: span.operation, duration_ms: null },
    });
    return span;
  }

  function endSpan(span, status) {
    if (!isPlainObject(span) || span.ended || !SPAN_STATUSES.has(status)) {
      state.invalid_spans += 1;
      return;
    }
    span.ended = true;
    const duration_ms = Math.max(0, Number(time.nowNs() - span.start_ns) / 1e6);
    emit({
      semantic_name: `execution.${status}`,
      trace_id: span.trace_id,
      span_id: span.span_id,
      parent_span_id: null,
      execution_id: span.execution_id,
      payload: { operation: span.operation, duration_ms },
    });
  }

  // Race one write against the remaining deadline. The record stays at the
  // head of the queue until a write is known to have completed: on timeout
  // the late write may still land, so a later retry can duplicate the line —
  // bounded telemetry accepts a rare duplicate over blocking the caller.

  async function writeBounded(record, budgetMs) {
    const writePromise = Promise.resolve()
      .then(() => write(record))
      .then((r) => (r && r.ok ? 'ok' : (r && r.reason) || 'write-failed'))
      .catch(() => 'write-failed');
    if (!Number.isFinite(budgetMs) || budgetMs <= 0) return 'deadline';
    let timer;
    try {
      return await Promise.race([
        writePromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve('deadline'), budgetMs);
          if (timer.unref) timer.unref();
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function pump(deadlineMs) {
    const started = time.nowMs();
    const deadline = Number.isFinite(deadlineMs) ? started + deadlineMs : null;
    const result = { status: 'ok', written: 0, dropped: 0, remaining: 0, elapsed_ms: 0 };

    while (state.queue.length > 0) {
      const remaining = deadline === null ? Infinity : deadline - time.nowMs();
      if (remaining <= 0) {
        result.status = 'partial';
        result.reason = 'deadline';
        break;
      }
      const record = state.queue[0];
      const outcome = await writeBounded(record, remaining);
      if (outcome === 'ok') {
        state.queue.shift();
        state.written += 1;
        result.written += 1;
        continue;
      }
      if (outcome === 'deadline') {
        result.status = 'partial';
        result.reason = 'deadline';
        break;
      }
      // Writer failure: drop the failed record (never silently requeue a
      // poison record into an infinite retry), abort the batch, report a
      // typed error — the caller's task is unaffected.
      state.queue.shift();
      state.dropped_write += 1;
      state.write_failures += 1;
      state.last_error = outcome;
      result.status = 'error';
      result.reason = outcome;
      result.dropped += 1;
      break;
    }

    result.remaining = state.queue.length;
    result.elapsed_ms = Math.max(0, time.nowMs() - started);
    return result;
  }

  async function flush({ deadlineMs } = {}) {
    // Serialize concurrent flushes: a second caller waits for the in-flight
    // pump (bounded by that pump's own deadline), then drains what remains.
    if (state.pumping) {
      try {
        await state.pumping;
      } catch {
        /* pump() never rejects; belt-and-suspenders */
      }
    }
    const run = pump(deadlineMs);
    state.pumping = run;
    try {
      return await run;
    } finally {
      if (state.pumping === run) state.pumping = null;
    }
  }

  function health() {
    return {
      stage: resolveStage(config),
      queue_depth: state.queue.length,
      queue_bound: bound,
      accepted: state.accepted,
      written: state.written,
      dropped_stage_off: state.dropped_stage_off,
      dropped_invalid: state.dropped_invalid,
      dropped_sanitized: state.dropped_sanitized,
      dropped_oldest: state.dropped_oldest,
      dropped_write: state.dropped_write,
      write_failures: state.write_failures,
      invalid_spans: state.invalid_spans,
      last_error: state.last_error,
    };
  }

  return { emit, startSpan, endSpan, flush, health };
}
