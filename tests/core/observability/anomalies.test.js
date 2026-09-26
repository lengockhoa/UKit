import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';

import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import { detectAnomalies, MIN_COHORT } from '../../../src/core/observability/analytics/anomalies.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

let seqCounter = 0;

function rec(overrides = {}) {
  const sequence = ++seqCounter;
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-A',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-A',
    session_id: 'session-A',
    project_ref: 'project-A',
    boot_id: 'boot-A',
    writer_id: 'writer-A',
    sequence,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: sequence * 1_000_000,
    importance: 'normal',
    privacy_class: 'private',
    payload: {},
    ...overrides,
  };
}

/**
 * One-trace fixture: execution root plus a single model span whose
 * measured duration (and thus the trace's critical path) is durationMs.
 * Cloned N times these traces form one shape cohort.
 */
function modelTrace(traceId, durationMs) {
  return [
    rec({
      semantic_name: 'execution.started',
      trace_id: traceId,
      span_id: `${traceId}-root`,
      parent_span_id: null,
      monotonic_ns: 0,
      payload: { operation: 'task' },
    }),
    rec({
      semantic_name: 'model.started',
      trace_id: traceId,
      span_id: `${traceId}-m`,
      parent_span_id: `${traceId}-root`,
      monotonic_ns: 1e6,
      payload: { operation: 'model-v1', attempt_index: 1 },
    }),
    rec({
      semantic_name: 'model.completed',
      trace_id: traceId,
      span_id: `${traceId}-m`,
      parent_span_id: `${traceId}-root`,
      monotonic_ns: (1 + durationMs) * 1e6,
      payload: { operation: 'model-v1', attempt_index: 1, duration_ms: durationMs },
    }),
    rec({
      semantic_name: 'execution.completed',
      trace_id: traceId,
      span_id: `${traceId}-root`,
      parent_span_id: null,
      monotonic_ns: (2 + durationMs) * 1e6,
      payload: { operation: 'task', duration_ms: durationMs + 2 },
    }),
  ];
}

/** ≥3 retries on the same model operation: 4 attempt spans, attempt_index 1-4. */
function retryStormTrace(traceId) {
  const records = [
    rec({
      semantic_name: 'execution.started',
      trace_id: traceId,
      span_id: `${traceId}-root`,
      parent_span_id: null,
      monotonic_ns: 0,
      payload: { operation: 'task' },
    }),
  ];
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    records.push(
      rec({
        semantic_name: 'model.started',
        trace_id: traceId,
        span_id: `${traceId}-m${attempt}`,
        parent_span_id: `${traceId}-root`,
        monotonic_ns: attempt * 100 * 1e6,
        payload: { operation: 'model-v1', attempt_index: attempt },
      }),
      rec({
        semantic_name: attempt === 4 ? 'model.completed' : 'model.failed',
        trace_id: traceId,
        span_id: `${traceId}-m${attempt}`,
        parent_span_id: `${traceId}-root`,
        monotonic_ns: (attempt * 100 + 50) * 1e6,
        payload: {
          operation: 'model-v1',
          attempt_index: attempt,
          duration_ms: 50,
          ...(attempt === 4 ? {} : { error_code: 'MODEL_ERROR' }),
        },
      }),
    );
  }
  records.push(
    rec({
      semantic_name: 'execution.completed',
      trace_id: traceId,
      span_id: `${traceId}-root`,
      parent_span_id: null,
      monotonic_ns: 500 * 1e6,
      payload: { operation: 'task', duration_ms: 500 },
    }),
  );
  return records;
}

/** Cache-miss spike: same shape as modelTrace plus `misses` cache.miss signals. */
function cacheMissTrace(traceId, misses) {
  const records = modelTrace(traceId, 100);
  for (let i = 0; i < misses; i += 1) {
    records.push(
      rec({
        semantic_name: 'cache.miss',
        trace_id: traceId,
        span_id: null,
        parent_span_id: null,
        monotonic_ns: (5 + i) * 1e6,
        payload: { tool: 'cache' },
      }),
    );
  }
  return records;
}

/** Verification gate outcome records (no span pair — gate-level events). */
function verificationTrace(traceId, { failed = false } = {}) {
  const records = modelTrace(traceId, 100);
  records.push(
    rec({
      semantic_name: 'verification.completed',
      trace_id: traceId,
      span_id: `${traceId}-ver`,
      parent_span_id: `${traceId}-root`,
      monotonic_ns: 400 * 1e6,
      payload: { operation: 'verification', outcome: failed ? 'failed' : 'passed' },
    }),
  );
  return records;
}

/** All real record_ids carried by a summary — the evidence resolution set. */
function resolvableIds(summary) {
  const ids = new Set();
  for (const span of summary.spans) {
    if (span.start_record_id) ids.add(span.start_record_id);
    if (span.end_record_id) ids.add(span.end_record_id);
  }
  if (summary.verification && Array.isArray(summary.verification.failed_refs)) {
    for (const id of summary.verification.failed_refs) ids.add(id);
  }
  return ids;
}

describe('detectAnomalies — duration-outlier (cohort percentile)', () => {
  it('cohort of 10 clean + 1 outlier trace → exactly one duration-outlier anomaly with resolvable evidence', () => {
    const summaries = [];
    for (let i = 0; i < 10; i += 1) {
      summaries.push(summarizeTrace(modelTrace(`trace-clean-${i}`, 100)));
    }
    summaries.push(summarizeTrace(modelTrace('trace-slow', 2000)));

    const anomalies = detectAnomalies(summaries);
    const outliers = anomalies.filter(
      (a) => a.payload && a.payload.kind === 'duration-outlier',
    );
    expect(outliers).toHaveLength(1);

    const anomaly = outliers[0];
    expect(anomaly.semantic_name).toBe('anomaly.detected');
    expect(anomaly.record_type).toBe('derived');
    expect(anomaly.trace_id).toBe('trace-slow');
    expect(anomaly.payload.detector).toBe('duration-outlier');
    expect(anomaly.payload.confidence.type).toBe('STATISTICAL');
    expect(typeof anomaly.payload.confidence.value).toBe('number');
    expect(anomaly.payload.confidence.value).toBeGreaterThan(1);
    expect(typeof anomaly.payload.cohort_key).toBe('string');

    const knownIds = resolvableIds(summaries[10]);
    expect(anomaly.payload.evidence_refs.length).toBeGreaterThan(0);
    for (const ref of anomaly.payload.evidence_refs) {
      expect(knownIds.has(ref)).toBe(true);
    }
  });

  it('clean corpus → zero anomalies (no invented baselines)', () => {
    const summaries = [];
    for (let i = 0; i < 10; i += 1) {
      summaries.push(summarizeTrace(modelTrace(`trace-clean-${i}`, 100)));
    }
    expect(detectAnomalies(summaries)).toEqual([]);
  });

  it('cohort below MIN_COHORT → no duration-outlier claim (honest-sample rule)', () => {
    const summaries = [
      summarizeTrace(modelTrace('trace-a', 100)),
      summarizeTrace(modelTrace('trace-b', 2000)),
    ];
    expect(summaries.length).toBeLessThan(MIN_COHORT);
    const outliers = detectAnomalies(summaries).filter(
      (a) => a.payload && a.payload.kind === 'duration-outlier',
    );
    expect(outliers).toEqual([]);
  });
});

describe('detectAnomalies — retry-storm and cache-miss-spike', () => {
  it('trace with ≥3 retries on the same operation → retry-storm anomaly', () => {
    const summary = summarizeTrace(retryStormTrace('trace-retry'));
    expect(summary.retries.retries).toBeGreaterThanOrEqual(3);

    const anomalies = detectAnomalies([summary]);
    const storms = anomalies.filter((a) => a.payload && a.payload.kind === 'retry-storm');
    expect(storms).toHaveLength(1);
    expect(storms[0].trace_id).toBe('trace-retry');
    expect(storms[0].payload.confidence.type).toBe('STATISTICAL');
    const knownIds = resolvableIds(summary);
    for (const ref of storms[0].payload.evidence_refs) {
      expect(knownIds.has(ref)).toBe(true);
    }
  });

  it('trace with a cache-miss spike → cache-miss-spike anomaly', () => {
    const summary = summarizeTrace(cacheMissTrace('trace-miss', 3));
    expect(summary.cache.misses).toBe(3);

    const anomalies = detectAnomalies([summary]);
    const spikes = anomalies.filter((a) => a.payload && a.payload.kind === 'cache-miss-spike');
    expect(spikes).toHaveLength(1);
    expect(spikes[0].trace_id).toBe('trace-miss');
    const knownIds = resolvableIds(summary);
    for (const ref of spikes[0].payload.evidence_refs) {
      expect(knownIds.has(ref)).toBe(true);
    }
  });
});

describe('detectAnomalies — verification-failure-cluster', () => {
  it('cohort of ≥3 verification-failed traces → one cluster anomaly', () => {
    const summaries = [0, 1, 2].map((i) =>
      summarizeTrace(verificationTrace(`trace-verfail-${i}`, { failed: true })),
    );
    const anomalies = detectAnomalies(summaries);
    const clusters = anomalies.filter(
      (a) => a.payload && a.payload.kind === 'verification-failure-cluster',
    );
    expect(clusters).toHaveLength(1);
    expect(clusters[0].payload.confidence.type).toBe('STATISTICAL');

    const knownIds = new Set();
    for (const s of summaries) for (const id of resolvableIds(s)) knownIds.add(id);
    for (const ref of clusters[0].payload.evidence_refs) {
      expect(knownIds.has(ref)).toBe(true);
    }
  });

  it('passing verifications never cluster', () => {
    const summaries = [0, 1, 2].map((i) =>
      summarizeTrace(verificationTrace(`trace-verpass-${i}`, { failed: false })),
    );
    const clusters = detectAnomalies(summaries).filter(
      (a) => a.payload && a.payload.kind === 'verification-failure-cluster',
    );
    expect(clusters).toEqual([]);
  });
});

describe('detectAnomalies — contract + purity', () => {
  it('malformed summaries throw TypeError (contract violation)', () => {
    expect(() => detectAnomalies('not-an-array')).toThrow(TypeError);
    expect(() => detectAnomalies([{ trace_id: 'x' }])).toThrow(TypeError);
    expect(() => detectAnomalies([{ spans: 'nope' }])).toThrow(TypeError);
    expect(() => detectAnomalies([{ spans: [] }])).toThrow(TypeError);
  });

  it('span-less event-only summaries are valid input — event-level detectors still run (C81 fix: projector TypeError)', () => {
    // A trace of only telemetry.dropped events has spans: [] — a legal
    // summarizeTrace output. detectAnomalies must accept it and the
    // event-level detectors must still fire with real evidence ids.
    const records = [
      rec({ semantic_name: 'telemetry.dropped', trace_id: 'trace-events', span_id: null, parent_span_id: null, monotonic_ns: 1e6, payload: { reason_code: 'SAMPLED_OUT', dropped_count: 5 } }),
      rec({ semantic_name: 'telemetry.dropped', trace_id: 'trace-events', span_id: null, parent_span_id: null, monotonic_ns: 2e6, payload: { reason_code: 'SAMPLED_OUT', dropped_count: 5 } }),
      rec({ semantic_name: 'telemetry.dropped', trace_id: 'trace-events', span_id: null, parent_span_id: null, monotonic_ns: 3e6, payload: { reason_code: 'SAMPLED_OUT', dropped_count: 5 } }),
    ];
    const summary = summarizeTrace(records);
    expect(summary.spans).toEqual([]);

    const anomalies = detectAnomalies([summary], {
      evidenceRecords: new Map([['trace-events', records]]),
    });
    const spikes = anomalies.filter((a) => a.payload && a.payload.kind === 'drop-rate-spike');
    expect(spikes).toHaveLength(1);
    expect(spikes[0].trace_id).toBe('trace-events');
    const ids = new Set(records.map((r) => r.record_id));
    for (const ref of spikes[0].payload.evidence_refs) {
      expect(ids.has(ref)).toBe(true);
    }
  });

  it('a mixed cohort (span-less + spanned summaries) does not throw', () => {
    const eventOnly = summarizeTrace([
      rec({ semantic_name: 'telemetry.redacted', trace_id: 'trace-evt', span_id: null, parent_span_id: null, payload: { count: 2 } }),
    ]);
    const spanned = summarizeTrace(modelTrace('trace-span', 100));
    expect(() => detectAnomalies([eventOnly, spanned])).not.toThrow();
  });

  it('same summaries → byte-identical anomalies (pure, deterministic)', () => {
    const summaries = [
      ...[0, 1, 2].map((i) => summarizeTrace(modelTrace(`trace-c-${i}`, 100))),
      summarizeTrace(retryStormTrace('trace-retry')),
      summarizeTrace(cacheMissTrace('trace-miss', 3)),
      ...[0, 1, 2].map((i) => summarizeTrace(verificationTrace(`trace-vf-${i}`, { failed: true }))),
    ];
    const first = detectAnomalies(summaries);
    const second = detectAnomalies(summaries);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('every emitted evidence_ref resolves to a real record_id of the input summaries', () => {
    const summaries = [
      ...[0, 1, 2].map((i) => summarizeTrace(modelTrace(`trace-c-${i}`, 100))),
      summarizeTrace(modelTrace('trace-slow', 3000)),
      summarizeTrace(retryStormTrace('trace-retry')),
      summarizeTrace(cacheMissTrace('trace-miss', 3)),
      ...[0, 1, 2].map((i) => summarizeTrace(verificationTrace(`trace-vf-${i}`, { failed: true }))),
    ];
    const knownIds = new Set();
    for (const s of summaries) for (const id of resolvableIds(s)) knownIds.add(id);

    const anomalies = detectAnomalies(summaries);
    expect(anomalies.length).toBeGreaterThan(0);
    for (const anomaly of anomalies) {
      for (const ref of anomaly.payload.evidence_refs) {
        expect(knownIds.has(ref)).toBe(true);
      }
      expect(anomaly.payload.evidence_refs).toEqual([...anomaly.payload.evidence_refs].sort());
    }
  });
});
