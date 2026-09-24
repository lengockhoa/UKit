import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import { computeFingerprint } from '../../../src/core/observability/analytics/fingerprints.js';
import { detectOpportunities } from '../../../src/core/observability/analytics/opportunities.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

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

// Span pair helper: started at startMs, ended at endMs with explicit duration.
function spanPair({ traceId = 'trace-A', spanId, parentSpanId = null, family = 'tool', status = 'completed', startMs, endMs, payload = {} }) {
  const startNs = startMs * 1e6;
  const endNs = endMs * 1e6;
  return [
    rec({
      semantic_name: `${family}.started`,
      trace_id: traceId,
      span_id: spanId,
      parent_span_id: parentSpanId,
      monotonic_ns: startNs,
      payload: { ...payload },
    }),
    rec({
      semantic_name: `${family}.${status}`,
      trace_id: traceId,
      span_id: spanId,
      parent_span_id: parentSpanId,
      monotonic_ns: endNs,
      payload: { duration_ms: endMs - startMs, ...payload },
    }),
  ];
}

// Clone a record set into a fresh trace identity: same structure, new IDs.
function cloneTrace(records, traceId) {
  const spanMap = new Map();
  return records.map((r, i) => {
    let spanId = null;
    if (typeof r.span_id === 'string') {
      if (!spanMap.has(r.span_id)) spanMap.set(r.span_id, `${traceId}-span-${spanMap.size}`);
      spanId = spanMap.get(r.span_id);
    }
    const parent = typeof r.parent_span_id === 'string' ? spanMap.get(r.parent_span_id) ?? null : null;
    return {
      ...r,
      record_id: `${traceId}-rec-${i}`,
      trace_id: traceId,
      span_id: spanId,
      parent_span_id: parent,
      execution_id: `exec-${traceId}`,
    };
  });
}

function corpusTrace(scenario) {
  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  return corpus.traces.find((t) => t.scenario === scenario);
}

describe('computeFingerprint — deterministic structural/failure fingerprints', () => {
  it('stable fingerprint on repeated pattern: identical hash, count, cohorts, refs, metric_version', () => {
    const retry = corpusTrace('retry');
    const summaries = [];
    for (let i = 0; i < 4; i += 1) {
      summaries.push(summarizeTrace(cloneTrace(retry.records, `trace-retry-${i}`)));
    }
    const fps = summaries.map((s) => computeFingerprint(s));
    for (const fp of fps) {
      expect(fp.hash).toBe(fps[0].hash);
      expect(fp.kind).toBe('retry');
      expect(fp.count).toBe(1); // one retry attempt per trace
      expect(fp.metric_version).toBe('df-m1');
    }
    // Same summary re-fingerprinted → same hash (pure function).
    expect(computeFingerprint(summaries[0]).hash).toBe(fps[0].hash);

    const opportunities = detectOpportunities(summaries);
    const opp = opportunities.find((o) => o.fingerprint.hash === fps[0].hash);
    expect(opp).toBeDefined();
    expect(opp.frequency).toBe(4);
    expect(opp.metric_version).toBe('df-m1');
    expect(opp.cohorts.length).toBeGreaterThan(0);
    expect(opp.evidence_refs.length).toBeGreaterThan(0);
    expect(opp.trace_refs).toEqual([
      'trace-retry-0',
      'trace-retry-1',
      'trace-retry-2',
      'trace-retry-3',
    ]);
  });
});

describe('detectOpportunities — ranking, coverage, confounds, evidence contract', () => {
  it('ranks by critical-path impact, not largest standalone duration', () => {
    // Pattern X (repeated 3x): parent owns the critical path (1000ms);
    // an 800ms tool span runs parallel inside it — expensive but NON-critical.
    const makeX = (traceId) => [
      rec({ semantic_name: 'execution.started', trace_id: traceId, span_id: `${traceId}-p`, monotonic_ns: 0, payload: { operation: 'task' } }),
      ...spanPair({ traceId, spanId: `${traceId}-tool`, parentSpanId: `${traceId}-p`, family: 'tool', startMs: 10, endMs: 810, payload: { operation: 'expensive-tool' } }),
      ...spanPair({ traceId, spanId: `${traceId}-m`, parentSpanId: `${traceId}-p`, family: 'model', startMs: 10, endMs: 110, payload: { operation: 'cheap-model' } }),
      rec({ semantic_name: 'execution.completed', trace_id: traceId, span_id: `${traceId}-p`, monotonic_ns: 1000 * 1e6, payload: { operation: 'task', duration_ms: 1000 } }),
    ];
    // Pattern Y (repeated 3x): single 400ms model span IS the critical path.
    const makeY = (traceId) => [
      rec({ semantic_name: 'execution.started', trace_id: traceId, span_id: `${traceId}-p`, monotonic_ns: 0, payload: { operation: 'task' } }),
      ...spanPair({ traceId, spanId: `${traceId}-m`, parentSpanId: `${traceId}-p`, family: 'model', startMs: 0, endMs: 400, payload: { operation: 'cheap-model' } }),
      rec({ semantic_name: 'execution.completed', trace_id: traceId, span_id: `${traceId}-p`, monotonic_ns: 400 * 1e6, payload: { operation: 'task', duration_ms: null } }),
    ];
    const summaries = [];
    for (let i = 0; i < 3; i += 1) summaries.push(summarizeTrace(makeX(`trace-x-${i}`)));
    for (let i = 0; i < 3; i += 1) summaries.push(summarizeTrace(makeY(`trace-y-${i}`)));

    const opportunities = detectOpportunities(summaries);
    const oppX = opportunities.find((o) => o.trace_refs.includes('trace-x-0'));
    const oppY = opportunities.find((o) => o.trace_refs.includes('trace-y-0'));
    expect(oppX).toBeDefined();
    expect(oppY).toBeDefined();
    // X's dominant span is 800ms standalone but contributes 0ms to the
    // critical path; Y's 400ms span is fully on the critical path.
    expect(oppX.estimated_savings.value).toBe(0);
    expect(oppY.estimated_savings.value).toBe(1200); // 400ms × 3 traces
    expect(oppY.estimated_savings.method).toBeTruthy();
    expect(opportunities.indexOf(oppY)).toBeLessThan(opportunities.indexOf(oppX));
  });

  it('small cohort / sampled data → inconclusive, no improvement claim, never outranks conclusive', () => {
    const makeRetry = (traceId, { incomplete = false } = {}) => [
      rec({ semantic_name: 'execution.started', trace_id: traceId, span_id: `${traceId}-p`, monotonic_ns: 0, payload: { operation: 'task' } }),
      ...spanPair({ traceId, spanId: `${traceId}-m1`, parentSpanId: `${traceId}-p`, family: 'model', startMs: 0, endMs: 100, payload: { attempt_index: 1, operation: 'model-v1' } }),
      ...spanPair({ traceId, spanId: `${traceId}-m2`, parentSpanId: `${traceId}-p`, family: 'model', startMs: 100, endMs: 250, payload: { attempt_index: 2, operation: 'model-v1' } }),
      rec({
        semantic_name: 'execution.completed',
        trace_id: traceId,
        span_id: `${traceId}-p`,
        monotonic_ns: 250 * 1e6,
        payload: { operation: 'task', duration_ms: null, ...(incomplete ? { telemetry_complete: false } : {}) },
      }),
    ];
    // Conclusive cluster: 3 complete traces of one pattern.
    const conclusive = [0, 1, 2].map((i) => summarizeTrace(makeRetry(`trace-ok-${i}`)));
    // Small cohort: only 2 traces of a different pattern (extra tool span).
    const small = [0, 1].map((i) =>
      summarizeTrace([
        ...makeRetry(`trace-small-${i}`),
        ...spanPair({ traceId: `trace-small-${i}`, spanId: `trace-small-${i}-t`, parentSpanId: `trace-small-${i}-p`, family: 'tool', startMs: 250, endMs: 300, payload: { operation: 'extra-tool' } }),
      ])
    );
    // Sampled cluster: 3 traces but telemetry incomplete.
    const sampled = [0, 1, 2].map((i) =>
      summarizeTrace([
        ...makeRetry(`trace-sampled-${i}`, { incomplete: true }),
        ...spanPair({ traceId: `trace-sampled-${i}`, spanId: `trace-sampled-${i}-t`, parentSpanId: `trace-sampled-${i}-p`, family: 'tool', startMs: 250, endMs: 320, payload: { operation: 'other-tool' } }),
      ])
    );

    const opportunities = detectOpportunities([...conclusive, ...small, ...sampled]);
    const oppOk = opportunities.find((o) => o.trace_refs.includes('trace-ok-0'));
    const oppSmall = opportunities.find((o) => o.trace_refs.includes('trace-small-0'));
    const oppSampled = opportunities.find((o) => o.trace_refs.includes('trace-sampled-0'));

    expect(oppOk.status).toBe('hypothesis');
    expect(oppSmall.status).toBe('inconclusive');
    expect(oppSmall.coverage.traces).toBe(2);
    expect(oppSampled.status).toBe('inconclusive');
    expect(oppSampled.coverage.sampled).toBe(3);
    // No improvement claim fields populated on inconclusive items.
    for (const opp of [oppSmall, oppSampled]) {
      expect(opp.estimated_savings.value).toBeNull();
    }
    // Inconclusive never ranks above conclusive.
    expect(opportunities.indexOf(oppOk)).toBeLessThan(opportunities.indexOf(oppSmall));
    expect(opportunities.indexOf(oppOk)).toBeLessThan(opportunities.indexOf(oppSampled));
  });

  it('mixed model versions → stratified cohorts + explicit confounded flag', () => {
    const makeRetry = (traceId, model) => [
      rec({ semantic_name: 'execution.started', trace_id: traceId, span_id: `${traceId}-p`, monotonic_ns: 0, payload: { operation: 'task' } }),
      ...spanPair({ traceId, spanId: `${traceId}-m1`, parentSpanId: `${traceId}-p`, family: 'model', startMs: 0, endMs: 100, payload: { attempt_index: 1, operation: model } }),
      ...spanPair({ traceId, spanId: `${traceId}-m2`, parentSpanId: `${traceId}-p`, family: 'model', startMs: 100, endMs: 250, payload: { attempt_index: 2, operation: model } }),
      rec({ semantic_name: 'execution.completed', trace_id: traceId, span_id: `${traceId}-p`, monotonic_ns: 250 * 1e6, payload: { operation: 'task', duration_ms: null } }),
    ];
    const summaries = [];
    for (let i = 0; i < 3; i += 1) summaries.push(summarizeTrace(makeRetry(`trace-v1-${i}`, 'model-v1')));
    for (let i = 0; i < 3; i += 1) summaries.push(summarizeTrace(makeRetry(`trace-v2-${i}`, 'model-v2')));

    const opportunities = detectOpportunities(summaries);
    const opp = opportunities.find((o) => o.trace_refs.includes('trace-v1-0'));
    expect(opp).toBeDefined();
    // Same structure → one cluster, but two model-version cohorts.
    expect(opp.frequency).toBe(6);
    expect(opp.confounded).toBe(true);
    expect(opp.cohorts.length).toBe(2);
    const keys = opp.cohorts.map((c) => c.key).sort();
    expect(keys).toEqual(['model-v1|df-m1', 'model-v2|df-m1']);
    // Stratified comparison only: each cohort carries its own numbers.
    for (const cohort of opp.cohorts) {
      expect(cohort.traces).toBe(3);
      expect(cohort.estimated_savings.value).toBe(450); // 150ms retry × 3
    }
  });

  it('evidence refs resolve to real record IDs; dangling ref → TypeError', () => {
    const retry = corpusTrace('retry');
    const summaries = [0, 1, 2].map((i) => summarizeTrace(cloneTrace(retry.records, `trace-ev-${i}`)));
    const opportunities = detectOpportunities(summaries);
    const knownIds = new Set();
    for (const s of summaries) {
      for (const span of s.spans) {
        if (span.start_record_id) knownIds.add(span.start_record_id);
        if (span.end_record_id) knownIds.add(span.end_record_id);
      }
    }
    for (const opp of opportunities) {
      for (const ref of opp.evidence_refs) {
        expect(knownIds.has(ref)).toBe(true);
      }
    }

    // Dangling: strip record IDs from the retry span → contract violation.
    const broken = summaries.map((s) => ({
      ...s,
      spans: s.spans.map((span) =>
        typeof span.attempt_index === 'number' && span.attempt_index > 1
          ? { ...span, start_record_id: null, end_record_id: null }
          : span
      ),
    }));
    expect(() => detectOpportunities(broken)).toThrow(TypeError);
  });
});
