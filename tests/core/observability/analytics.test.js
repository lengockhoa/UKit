import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import { cohortize } from '../../../src/core/observability/analytics/cohorts.js';
import { rebuildIndex } from '../../../src/core/observability/analytics/rebuild.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-analytics-'));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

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

describe('summarizeTrace — causal critical path, retries/drops/cache, unknowns', () => {
  it('critical path is causal: parallel branches take the max, never the sum', () => {
    const records = [
      // parent span: open interval 0..500, own duration unknown (null)
      rec({
        semantic_name: 'execution.started',
        span_id: 'span-parent',
        monotonic_ns: 0,
        payload: { operation: 'task' },
      }),
      ...spanPair({ spanId: 'span-fast', parentSpanId: 'span-parent', family: 'tool', startMs: 10, endMs: 90 }),
      ...spanPair({ spanId: 'span-slow', parentSpanId: 'span-parent', family: 'model', startMs: 10, endMs: 430 }),
      rec({
        semantic_name: 'execution.completed',
        span_id: 'span-parent',
        monotonic_ns: 500 * 1e6,
        payload: { operation: 'task', duration_ms: null },
      }),
    ];
    const summary = summarizeTrace(records);
    expect(summary.trace_id).toBe('trace-A');
    // 80ms + 420ms parallel under one parent → 420, never 500.
    expect(summary.critical_path_ms).toBe(420);
  });

  it('critical path: sequential children accumulate via wall-clock extent; parent duration dominates when larger', () => {
    const sequential = [
      rec({ semantic_name: 'execution.started', span_id: 'p', monotonic_ns: 0, payload: {} }),
      ...spanPair({ spanId: 'c1', parentSpanId: 'p', startMs: 0, endMs: 80 }),
      ...spanPair({ spanId: 'c2', parentSpanId: 'p', startMs: 80, endMs: 500 }),
      rec({ semantic_name: 'execution.completed', span_id: 'p', monotonic_ns: 500 * 1e6, payload: { duration_ms: null } }),
    ];
    expect(summarizeTrace(sequential).critical_path_ms).toBe(500);

    const parentDominates = [
      rec({ semantic_name: 'execution.started', span_id: 'p', monotonic_ns: 0, payload: {} }),
      ...spanPair({ spanId: 'c1', parentSpanId: 'p', startMs: 10, endMs: 90 }),
      rec({ semantic_name: 'execution.completed', span_id: 'p', monotonic_ns: 900 * 1e6, payload: { duration_ms: 900 } }),
    ];
    expect(summarizeTrace(parentDominates).critical_path_ms).toBe(900);
  });

  it('missing/sampled data is flagged; percentiles and resource totals stay null, never fabricated', () => {
    const records = [
      rec({ semantic_name: 'execution.started', span_id: 'span-root', monotonic_ns: 0, payload: {} }),
      ...spanPair({
        spanId: 'span-m1', parentSpanId: 'span-root', family: 'model', status: 'failed',
        startMs: 5, endMs: 125,
        payload: { attempt_index: 1, error_code: 'MODEL_ERROR', resource: { value: null, source: 'UNKNOWN' } },
      }),
      rec({
        semantic_name: 'telemetry.dropped',
        span_id: 'span-drop', parentSpanId: 'span-root', monotonic_ns: 130 * 1e6,
        importance: 'high',
        payload: { reason_code: 'QUEUE_OVERFLOW', dropped_count: 3, telemetry_complete: false },
      }),
      rec({ semantic_name: 'execution.failed', span_id: 'span-root', monotonic_ns: 140 * 1e6, payload: { duration_ms: null, error_code: 'MODEL_ERROR' } }),
    ];
    const summary = summarizeTrace(records);
    expect(summary.telemetry_complete).toBe(false);
    expect(summary.drops.dropped_count).toBe(3);
    expect(summary.drops.by_reason.QUEUE_OVERFLOW).toBe(3);
    // Host-blind usage: UNKNOWN stays unknown — no invented token total.
    expect(summary.resource.total_value).toBeNull();
    expect(summary.resource.unknown_count).toBe(1);
    expect(summary.resource.sources.UNKNOWN).toBe(1);
    // n=1 span duration < p50 minimum sample (2) → null, not a fabricated number.
    expect(summary.durations.overall.count).toBe(1);
    expect(summary.durations.overall.p50).toBeNull();
    expect(summary.durations.overall.p95).toBeNull();
    expect(summary.durations.overall.p99).toBeNull();
    // No cache records → hit_rate is unknown (null), never 0.
    expect(summary.cache.observed).toBe(false);
    expect(summary.cache.hit_rate).toBeNull();
  });

  it('cache metrics compute only when cache records exist; retries count attempts > 1', () => {
    const records = [
      rec({ semantic_name: 'execution.started', span_id: 'span-root', monotonic_ns: 0, payload: {} }),
      rec({ semantic_name: 'cache.hit', span_id: 'span-c1', parentSpanId: 'span-root', monotonic_ns: 10 * 1e6, payload: { seam: 'prompt' } }),
      rec({ semantic_name: 'cache.miss', span_id: 'span-c2', parentSpanId: 'span-root', monotonic_ns: 20 * 1e6, payload: { seam: 'prompt' } }),
      rec({ semantic_name: 'cache.hit', span_id: 'span-c3', parentSpanId: 'span-root', monotonic_ns: 30 * 1e6, payload: { seam: 'prompt' } }),
      ...spanPair({ spanId: 'span-m1', parentSpanId: 'span-root', family: 'model', startMs: 40, endMs: 160, payload: { attempt_index: 1, resource: { value: 100, source: 'PROVIDER' } } }),
      ...spanPair({ spanId: 'span-m2', parentSpanId: 'span-root', family: 'model', startMs: 170, endMs: 320, payload: { attempt_index: 2, resource: { value: 200, source: 'PROVIDER' } } }),
      rec({ semantic_name: 'execution.completed', span_id: 'span-root', monotonic_ns: 330 * 1e6, payload: { duration_ms: 330 } }),
    ];
    const summary = summarizeTrace(records);
    expect(summary.cache.observed).toBe(true);
    expect(summary.cache.hits).toBe(2);
    expect(summary.cache.misses).toBe(1);
    expect(summary.cache.hit_rate).toBeCloseTo(2 / 3);
    expect(summary.retries.model_attempts).toBe(2);
    expect(summary.retries.retries).toBe(1);
    expect(summary.resource.total_value).toBe(300);
    expect(summary.resource.sources.PROVIDER).toBe(2);
    expect(summary.telemetry_complete).toBe(true);
  });
});

describe('rebuildIndex — deterministic rebuild from retained segments', () => {
  it('rebuild is deterministic and byte-identical over a recorder-written store', async () => {
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    const inputs = corpus.traces.flatMap((t) => t.records);

    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: { observability: { stage: 'default' } } });
    for (const r of inputs) expect(recorder.emit(r).status).toBe('accepted');
    const flush = await recorder.flush({ deadlineMs: 30_000 });
    expect(flush.status).toBe('ok');

    const first = await rebuildIndex(root);
    const second = await rebuildIndex(root);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));

    expect(first.coverage.traces).toBe(corpus.traces.length);
    expect(first.coverage.records_read).toBe(inputs.length);
    expect(first.summaries).toHaveLength(corpus.traces.length);
    for (const summary of first.summaries) {
      expect(summary.metric_version).toBe('df-m1');
      expect(summary.coverage.records).toBeGreaterThan(0);
      expect(typeof summary.telemetry_complete).toBe('boolean');
    }
    // Corpus denominators: the dropped-scenario trace is flagged, the clean
    // success trace is complete.
    const byId = new Map(first.summaries.map((s) => [s.trace_id, s]));
    expect(byId.get('trace-0001').telemetry_complete).toBe(true);
    expect(byId.get('trace-0004').telemetry_complete).toBe(false);
    expect(byId.get('trace-0004').drops.dropped_count).toBe(3);
    // Host-blind traces report unknown resource, never 0.
    expect(byId.get('trace-0003').resource.total_value).toBeNull();
  });

  it('truncated tail, mixed schema versions and corrupt sealed segments degrade with typed coverage gaps', async () => {
    const root = path.join(tmp(), 'segments');
    const good = [
      rec({ semantic_name: 'execution.started', trace_id: 'trace-good', span_id: 'span-g', monotonic_ns: 0, payload: {} }),
      rec({ semantic_name: 'execution.completed', trace_id: 'trace-good', span_id: 'span-g', monotonic_ns: 50 * 1e6, payload: { duration_ms: 50 } }),
    ];
    for (const r of good) {
      const res = await appendRecord(root, r);
      expect(res.ok).toBe(true);
    }
    const activePath = path.join(root, 'active.jsonl');

    // Mixed schema version: a future-version record written behind the
    // writer's back — the reader must reject it explicitly, not parse it.
    const future = { ...good[0], record_id: 'rec-future-1', schema_version: SCHEMA_VERSION + 1, sequence: 900 };
    fs.appendFileSync(activePath, `${JSON.stringify(future)}\n`);

    // Partial tail: hard-kill artifact — a record fragment with no newline.
    fs.appendFileSync(activePath, '{"record_type":"fact","semantic_name":"execution.star');

    // Corrupt sealed segment: checksum mismatch → quarantine, never served.
    const sealedName = 'seg-000001-boot-A-writer-A.jsonl';
    fs.writeFileSync(path.join(root, sealedName), `${JSON.stringify(good[0])}\n`);
    fs.writeFileSync(path.join(root, 'seg-000001-boot-A-writer-A.meta.json'), JSON.stringify({ checksum: 'sha256:deadbeef' }));

    const result = await rebuildIndex(root);
    // Valid records still summarize; gaps are typed and counted.
    expect(result.summaries.map((s) => s.trace_id)).toEqual(['trace-good']);
    expect(result.coverage.partial_tail_bytes).toBeGreaterThan(0);
    expect(result.coverage.corrupt_lines).toBeGreaterThanOrEqual(1);
    expect(result.coverage.quarantined_segments).toBe(1);
    expect(result.coverage.degraded.length).toBeGreaterThan(0);
    expect(result.ok).toBe(false);
  });
});
describe('cohortize — task_type stratification', () => {
  function syntheticSummary(traceId, taskType, fields = {}) {
    return {
      trace_id: traceId,
      task_type: taskType,
      metric_version: 'df-m1',
      telemetry_complete: true,
      spans: [
        { span_id: 's1', family: 'exec', parent_span_id: null },
      ],
      coverage: { records: 3, spans: 1, open_spans: 0, orphan_spans: 0, duplicate_ends: 0 },
      resource: { total_value: 100, numeric_count: 1, unknown_count: 0, sources: { PROVIDER: 100 } },
      ...fields,
    };
  }

  it('cohort key gains task_type component; cohorts carry the task_type field', () => {
    const summaries = [
      syntheticSummary('t-1', 'code_edit'),
      syntheticSummary('t-2', 'recall'),
      syntheticSummary('t-3', 'code_edit'),
    ];
    const cohorts = [...cohortize(summaries).values()];

    const edit = cohorts.find((c) => c.task_type === 'code_edit');
    const recall = cohorts.find((c) => c.task_type === 'recall');
    expect(edit).toBeDefined();
    expect(recall).toBeDefined();
    expect(edit.count).toBe(2);
    expect(recall.count).toBe(1);
    expect(edit.key).toContain('task_type=code_edit');
    expect(recall.key).toContain('task_type=recall');
  });

  it('summary without task_type lands in an UNKNOWN cohort with its own denominators', () => {
    const summaries = [
      syntheticSummary('t-1', 'code_edit'),
      syntheticSummary('t-2', undefined),
    ];
    delete summaries[1].task_type;
    const cohorts = [...cohortize(summaries).values()];

    const unknown = cohorts.find((c) => c.task_type === 'UNKNOWN');
    expect(unknown).toBeDefined();
    expect(unknown.key).toContain('task_type=UNKNOWN');
    expect(unknown.count).toBe(1);
    expect(unknown.denominators.traces).toBe(1);
    expect(unknown.denominators.records).toBe(3);
    // never coerced into the named task_type bucket
    const edit = cohorts.find((c) => c.task_type === 'code_edit');
    expect(edit.count).toBe(1);
  });
});
