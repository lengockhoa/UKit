/**
 * recorder.js (TASK-007, SPEC §5 DF-FR04/DF-FR08, §8) — the single semantic
 * emission seam.
 *
 *   createRecorder({ root, config, queueSize?, writer?, clock? })
 *     → { emit, startSpan, endSpan, flush, health }
 *
 * Pipeline per emit(): stage gate → fill missing envelope fields →
 * validateSemanticRecord → sanitizeObserved → sampling decider → bounded
 * in-memory queue. Nothing reaches disk from emit(); flush() drains the
 * queue through the segment store's appendRecord (TASK-006) — the recorder
 * composes the writer, it never reimplements writes.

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
 * DF2-FR02: when `observability.sampling` resolves to a policy (see
 * emit/config.js), every kept record is stamped
 * `sampling:{policy_version, rate}` with its EFFECTIVE keep rate and a
 * seeded-bucket decider evicts records pre-queue:
 * `bucket = murmurHash(record_id, seed) % 10000`, kept iff
 * `bucket < round(rate * 10000)` — same record_id + seed always lands the
 * same decision, and `samplingSeed` is injectable for tests. `critical`
 * importance is never sampled (effective rate 1 regardless of config).
 * Sampled drops never emit per-record telemetry on the hot path: they
 * accumulate into `pending_sampled` and flush() enqueues ONE
 * telemetry.dropped{reason_code:'SAMPLED_OUT', dropped_count} aggregate per
 * flush; a malformed config latch surfaces once per boot as
 * telemetry.dropped{reason_code:'CONFIG_INVALID'}. Self-records are built
 * through the same validate/sanitize path but are never recursively
 * sampled.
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
import {
  resolveStage,
  resolveSampling,
  samplingConfigInvalid,
  samplingConfigInvalidReported,
  markSamplingConfigInvalidReported,
} from './config.js';

const DEFAULT_QUEUE_SIZE = 1024;
const SAMPLING_BUCKETS = 10000;
const SAMPLING_SEED = 0;
const SPAN_STATUSES = new Set(['completed', 'failed', 'blocked']);
// Semantic names whose payload carries typed resource usage (DF-FR08).
const RESOURCE_SEMANTICS = new Set(['model.completed', 'model.failed']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// DF2-FR02 decider: murmur-like seeded hash of record_id → bucket in
// [0, SAMPLING_BUCKETS). Pure integer math — no allocation, no IO, and the
// same (record_id, seed) always yields the same bucket across hosts so a
// sampling run is replayable from the recorded ids alone.
function samplingBucket(recordId, seed) {
  let h = (seed >>> 0) ^ recordId.length;
  for (let i = 0; i < recordId.length; i++) {
    h = Math.imul(h ^ recordId.charCodeAt(i), 0x5bd1e995);
    h ^= h >>> 13;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) % SAMPLING_BUCKETS;
}

// 'critical' is never sampled (DF2-FR02): effective keep rate is 1 even
// when the policy carries rates.critical below 1 — a misconfigured
// critical rate can never shed the records kept for crash diagnosis.
function effectiveSamplingRate(policy, importance) {
  if (importance === 'critical') return 1;
  const rate = policy.rates[importance];
  return typeof rate === 'number' ? rate : 1;
}

function keptBySampling(recordId, rate, seed) {
  if (rate >= 1) return true;
  if (rate <= 0) return false;
  if (typeof recordId !== 'string' || recordId.length === 0) return true;
  return samplingBucket(recordId, seed) < Math.round(rate * SAMPLING_BUCKETS);
}

function stampSampling(candidate, policy) {
  if (policy !== null && isPlainObject(candidate)) {
    candidate.sampling = {
      policy_version: policy.policy_version,
      rate: effectiveSamplingRate(policy, candidate.importance),
    };
  }
}

function defaultClock() {
  return {
    nowMs: () => Date.now(),
    nowNs: () => process.hrtime.bigint(),
    iso: () => new Date().toISOString(),
  };
}

export function createRecorder({ root, config, queueSize, writer, clock, samplingSeed } = {}) {
  const bound = Number.isInteger(queueSize) && queueSize > 0 ? queueSize : DEFAULT_QUEUE_SIZE;
  const write = typeof writer === 'function' ? writer : (record) => appendRecord(root, record);
  const time = clock && typeof clock.nowNs === 'function' ? clock : defaultClock();
  const seed = Number.isFinite(samplingSeed) ? samplingSeed >>> 0 : SAMPLING_SEED;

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
    dropped_sampled: 0,
    pending_sampled: 0,
    flushes: 0,
    last_flush: null,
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
      const policy = resolveSampling(config);
      const candidate = isPlainObject(record) ? fillEnvelope(record) : record;
      stampSampling(candidate, policy);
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
      if (policy !== null && !keptBySampling(candidate.record_id, candidate.sampling.rate, seed)) {
        state.dropped_sampled += 1;
        state.pending_sampled += 1;
        return { status: 'dropped', reason: 'sampled-out' };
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

  // Recorder-originated telemetry (drop aggregates, config faults) goes
  // through the same fill/validate/sanitize path as caller records but
  // bypasses the decider — a self-record is never recursively sampled. On a
  // full queue the oldest record is evicted for it, same policy as emit().
  function queueSelfRecord(record, policy) {
    const candidate = fillEnvelope(record);
    stampSampling(candidate, policy);
    const validation = validateSemanticRecord(candidate);
    if (!validation.ok) return false;
    const clean = sanitizeObserved(candidate);
    if (!clean.ok) return false;
    if (state.queue.length >= bound) {
      state.queue.shift();
      state.dropped_oldest += 1;
    }
    state.queue.push(clean.record);
    return true;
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
    if (!Number.isFinite(budgetMs) || budgetMs <= 0) {
      // No deadline (Infinity) → await the write unbounded; a non-positive
      // budget reports deadline without starting another write race.
      return Number.isFinite(budgetMs) ? 'deadline' : writePromise;
    }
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

  // While the write was in flight, emit() may have evicted this record (full
  // queue) or discard() emptied the queue: the head is then a different record.
  function dequeue(record) {
    if (state.queue[0] === record) state.queue.shift();
  }

  async function settledWithin(promise, ms) {
    let timer;
    try {
      return await Promise.race([
        promise.then(() => true, () => true),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), Math.max(0, ms));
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
        dequeue(record);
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
      dequeue(record);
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
    // `while`: several callers may wait for one pump, and only one may take over.
    // Each caller keeps its own deadline, however many pumps it waits behind.
    const started = time.nowMs();
    const until = Number.isFinite(deadlineMs) ? started + deadlineMs : null;
    while (state.pumping) {
      if (until === null) {
        await state.pumping.catch(() => {}); // pump() never rejects; belt-and-suspenders
      } else if (!await settledWithin(state.pumping, until - time.nowMs())) {
        return {
          status: 'partial', reason: 'deadline', written: 0, dropped: 0,
          remaining: state.queue.length, elapsed_ms: Math.max(0, time.nowMs() - started),
        };
      }
    }
    // Drain pending self-telemetry into the same flush: ONE aggregate per
    // reason — sampled drops are rate-limited to a single queued record per
    // flush (never recursively sampled), and the malformed-config latch is
    // reported once per boot. The aggregate record itself stays queued if
    // its write fails, so the count is never silently lost before landing.
    const policyAtFlush = resolveSampling(config);
    if (state.pending_sampled > 0) {
      const count = state.pending_sampled;
      if (queueSelfRecord({
        semantic_name: 'telemetry.dropped',
        payload: { reason_code: 'SAMPLED_OUT', dropped_count: count },
      }, policyAtFlush)) {
        state.pending_sampled = 0;
      }
    }
    // TASK-C91-015 (W3-OB2): the report latch lives in config.js at process
    // scope — observability-emit.mjs creates one recorder per emit, so a per-recorder
    // flag re-reported CONFIG_INVALID on every emit. Mirror parity: claim
    // before queueing (the mirror sets its flag before the bounded write).
    if (samplingConfigInvalid() && !samplingConfigInvalidReported()) {
      markSamplingConfigInvalidReported();
      queueSelfRecord({
        semantic_name: 'telemetry.dropped',
        payload: { reason_code: 'CONFIG_INVALID', dropped_count: 1 },
      }, policyAtFlush);
    }
    const run = pump(until === null ? deadlineMs : Math.max(0, until - time.nowMs()));
    state.pumping = run;
    try {
      const result = await run;
      state.flushes += 1;
      state.last_flush = result;
      return result;
    } finally {
      if (state.pumping === run) state.pumping = null;
    }
  }

  function health() {
    return {
      boot_id: state.boot_id,
      writer_id: state.writer_id,
      flushes: state.flushes,
      last_flush: state.last_flush,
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
      dropped_sampled: state.dropped_sampled,
      invalid_spans: state.invalid_spans,
      last_error: state.last_error,
    };
  }

  // For a caller that will send the same records again: forget the ones still queued.
  function discard() {
    return state.queue.splice(0).length;
  }

  return { emit, startSpan, endSpan, flush, health, discard };
}
