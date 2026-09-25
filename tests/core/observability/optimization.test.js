import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createOptimizationStore,
  OPTIMIZATION_STORE_FILE,
} from '../../../src/core/observability/evaluation/optimizationKnowledge.js';
import {
  buildEvaluatorPacket,
  PACKET_MAX_BYTES,
} from '../../../src/core/observability/evaluation/aiPacket.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const leakCorpus = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'tests/fixtures/observability/leak-corpus.json'), 'utf8'),
);

function tmpRoot(prefix = 'ukit-opt-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function listFilesRecursive(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out.sort();
}

function readStoreLines(root) {
  const file = path.join(root, OPTIMIZATION_STORE_FILE);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0);
}

// --- synthetic TraceSummary fixture (deterministic, no model calls) ---

function makeSummary({
  traceId = 'trace-1',
  operation = 'read',
  status = 'completed',
  durationMs = 120,
  telemetryComplete = true,
  drops = { events: 0, dropped_count: 0, by_reason: {}, redacted: 0, recovered: 0 },
  retries = { model_attempts: 0, retries: 0, failed_spans: 0 },
  resource = { total_value: null, numeric_count: 0, unknown_count: 0, sources: {} },
  spanCount = 1,
} = {}) {
  const spans = [];
  for (let i = 0; i < spanCount; i += 1) {
    spans.push({
      span_id: `${traceId}-span-${i}`,
      parent_span_id: i === 0 ? null : `${traceId}-span-0`,
      family: i === 0 ? 'execution' : 'tool',
      operation,
      status,
      attempt_index: null,
      start_ns: i * 1_000_000,
      end_ns: (i + 1) * 1_000_000,
      duration_ms: durationMs,
      start_record_id: `${traceId}-rec-${i}-start`,
      end_record_id: `${traceId}-rec-${i}-end`,
    });
  }
  return {
    trace_id: traceId,
    spans,
    durations: {
      overall: { count: spanCount, p50: durationMs, p95: null, p99: null },
      execution: { count: 1, p50: durationMs, p95: null, p99: null },
      tool: { count: Math.max(0, spanCount - 1), p50: durationMs, p95: null, p99: null },
      model: { count: 0, p50: null, p95: null, p99: null },
    },
    critical_path_ms: durationMs * spanCount,
    retries,
    drops,
    cache: { observed: false, hits: 0, misses: 0, hit_rate: null },
    resource,
    telemetry_complete: telemetryComplete,
    coverage: {
      records: spanCount * 2,
      records_with_trace: spanCount * 2,
      spans: spanCount,
      open_spans: 0,
      orphan_spans: 0,
      duplicate_ends: 0,
      trace_ids: 1,
    },
    metric_version: 'df-m1',
  };
}

function baseEntry(overrides = {}) {
  return {
    opportunity_id: 'opp-abc123',
    hypothesis: 'tool span dominates critical path',
    baseline: { critical_path_ms: 400, metric_version: 'df-m1' },
    variant: { critical_path_ms: 250, metric_version: 'df-m1' },
    evidence_refs: ['trace-1-rec-0-end', 'trace-2-rec-0-end'],
    guardrail: { metric: 'failure_rate', max_regression: 0 },
    decision: 'hypothesis',
    provenance: { source: 'derived_metric' },
    versions: { metric_version: 'df-m1', evaluator: 'none', ukit: 'test' },
    rollback_criterion: 'failure_rate increases on canary cohort',
    ...overrides,
  };
}

describe('optimizationKnowledge — append-only evidence-linked KB', () => {
  it('full lineage persists: hypothesis→experiment→guardrail→decision→rollback round-trips identically', () => {
    const root = tmpRoot();
    const store = createOptimizationStore({ root, clock: () => '2026-09-24T00:00:00.000Z' });

    const entry = baseEntry({
      decision: 'promoted',
      controlled_rollout: { evidence_refs: ['rollout-rec-1', 'rollout-rec-2'] },
      alternative_explanations: ['canary cohort skew', 'release-window confound'],
      applied: true,
    });
    const { id } = store.recordOptimization(entry);
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);

    const listed = store.listOptimizations();
    expect(listed).toHaveLength(1);
    const record = listed[0];
    expect(record.id).toBe(id);
    expect(record.opportunity_id).toBe('opp-abc123');
    expect(record.baseline).toEqual({ critical_path_ms: 400, metric_version: 'df-m1' });
    expect(record.variant).toEqual({ critical_path_ms: 250, metric_version: 'df-m1' });
    expect(record.evidence_refs).toEqual(['trace-1-rec-0-end', 'trace-2-rec-0-end']);
    expect(record.guardrail).toEqual({ metric: 'failure_rate', max_regression: 0 });
    expect(record.decision).toBe('promoted');
    expect(record.applied).toBe(true);
    expect(record.controlled_rollout).toEqual({ evidence_refs: ['rollout-rec-1', 'rollout-rec-2'] });
    expect(record.versions).toEqual({ metric_version: 'df-m1', evaluator: 'none', ukit: 'test' });
    expect(record.rollback_criterion).toBe('failure_rate increases on canary cohort');
    expect(record.created_at).toBe('2026-09-24T00:00:00.000Z');

    // Re-read from disk yields identical record (fresh store instance).
    const reread = createOptimizationStore({ root }).listOptimizations();
    expect(reread).toEqual(listed);
  });

  it('unsupported AI finding is stored as unsupported and can never be promoted', () => {
    const root = tmpRoot();
    const store = createOptimizationStore({ root });

    // Missing evidence refs → unsupported.
    const noEvidence = store.recordOptimization(baseEntry({ evidence_refs: [] }));
    // Unknown provenance source → unsupported.
    const badProvenance = store.recordOptimization(
      baseEntry({ provenance: { source: 'mystery_layer' } }),
    );
    // Caller ASKS for promoted on an unsupported finding → still unsupported.
    const promotedAttempt = store.recordOptimization(
      baseEntry({ evidence_refs: [], decision: 'promoted', applied: true }),
    );

    const records = store.listOptimizations();
    expect(records).toHaveLength(3);
    for (const record of records) {
      expect(record.decision).toBe('unsupported');
      expect(record.applied).toBe(false);
    }
    expect(records.map((r) => r.id)).toEqual([noEvidence.id, badProvenance.id, promotedAttempt.id]);

    // A SUPPORTED finding still cannot be promoted without controlled-rollout evidence.
    expect(() =>
      store.recordOptimization(baseEntry({ decision: 'promoted' })),
    ).toThrow(TypeError);
    expect(() => store.recordOptimization(baseEntry({ applied: true }))).toThrow(TypeError);
  });

  it('rollback preserves the original entry immutably; reversal is a NEW linked record', () => {
    const root = tmpRoot();
    const store = createOptimizationStore({ root, clock: () => '2026-09-24T00:00:00.000Z' });

    const original = store.recordOptimization(
      baseEntry({
        decision: 'promoted',
        applied: true,
        controlled_rollout: { evidence_refs: ['rollout-rec-1'] },
        alternative_explanations: ['confounder-x'],
      }),
    );
    const linesAfterFirst = readStoreLines(root);
    expect(linesAfterFirst).toHaveLength(1);

    // Regression observed after rollout → reversal stored as a new linked entry.
    const reversal = store.recordOptimization(
      baseEntry({
        decision: 'rolled_back',
        applied: false,
        supersedes: [original.id],
        hypothesis: 'rollout regressed failure_rate — revert',
        evidence_refs: ['regression-rec-9'],
      }),
    );

    const linesAfterSecond = readStoreLines(root);
    expect(linesAfterSecond).toHaveLength(2);
    // Append-only: the original line is byte-identical, never rewritten.
    expect(linesAfterSecond[0]).toBe(linesAfterFirst[0]);

    const records = store.listOptimizations();
    expect(records).toHaveLength(2);
    expect(records[0].id).toBe(original.id);
    expect(records[0].decision).toBe('promoted'); // negative result kept, never erased
    expect(records[1].id).toBe(reversal.id);
    expect(records[1].decision).toBe('rolled_back');
    expect(records[1].supersedes).toEqual([original.id]);

    // Filter support.
    expect(store.listOptimizations({ decision: 'rolled_back' })).toHaveLength(1);
    expect(store.listOptimizations({ opportunity_id: 'opp-abc123' })).toHaveLength(2);
    expect(store.listOptimizations({ opportunity_id: 'opp-nope' })).toHaveLength(0);
  });
});

describe('optimizationKnowledge — alternative_explanations promotion guard (GAP-a)', () => {
  it('promoted record WITH controlled_rollout.evidence_refs + alternative_explanations round-trips verbatim', () => {
    const root = tmpRoot();
    const store = createOptimizationStore({ root, clock: () => '2026-09-25T00:00:00.000Z' });

    const { id } = store.recordOptimization(
      baseEntry({
        decision: 'promoted',
        applied: true,
        controlled_rollout: { evidence_refs: ['rollout-rec-1'] },
        alternative_explanations: ['warm cache in canary cohort', 'release window overlap'],
      }),
    );

    const record = store.listOptimizations()[0];
    expect(record.id).toBe(id);
    expect(record.decision).toBe('promoted');
    expect(record.alternative_explanations).toEqual([
      'release window overlap',
      'warm cache in canary cohort',
    ]);
    expect(record.created_at).toBe('2026-09-25T00:00:00.000Z');

    // Fresh store reads identical record.
    expect(createOptimizationStore({ root }).listOptimizations()).toEqual([record]);
  });

  it('promoted with evidence_refs but missing/empty alternative_explanations throws naming the field', () => {
    const store = createOptimizationStore({ root: tmpRoot() });
    const rollout = { evidence_refs: ['rollout-rec-1'] };

    for (const alt of [undefined, [], ['']]) {
      expect(() =>
        store.recordOptimization(
          baseEntry({ decision: 'promoted', controlled_rollout: rollout, alternative_explanations: alt }),
        ),
      ).toThrowError(/alternative_explanations/);
    }

    // applied:true path also enforces alternatives — distinct from the evidence_refs message.
    expect(() =>
      store.recordOptimization(
        baseEntry({ applied: true, controlled_rollout: rollout }),
      ),
    ).toThrowError(/alternative_explanations/);
    expect(() => store.recordOptimization(baseEntry({ applied: true }))).toThrowError(
      /controlled_rollout\.evidence_refs/,
    );
  });

  it('reversal via supersedes keeps original and alternatives stored on the new record', () => {
    const root = tmpRoot();
    const store = createOptimizationStore({ root });

    const original = store.recordOptimization(
      baseEntry({
        decision: 'promoted',
        applied: true,
        controlled_rollout: { evidence_refs: ['rollout-rec-1'] },
        alternative_explanations: ['confounder-a'],
      }),
    );
    const reversal = store.recordOptimization(
      baseEntry({
        decision: 'rolled_back',
        supersedes: [original.id],
        evidence_refs: ['regression-rec-9'],
      }),
    );

    const records = store.listOptimizations();
    expect(records).toHaveLength(2);
    expect(records[0].id).toBe(original.id);
    expect(records[0].alternative_explanations).toEqual(['confounder-a']);
    expect(records[1].id).toBe(reversal.id);
    expect(records[1].supersedes).toEqual([original.id]);
    expect(records[1].alternative_explanations).toEqual([]);
  });

  it('hypothesis with no evidence refs is stored unsupported; alternatives optional', () => {
    const store = createOptimizationStore({ root: tmpRoot() });
    const { id } = store.recordOptimization(baseEntry({ evidence_refs: [] }));
    const record = store.listOptimizations()[0];
    expect(record.id).toBe(id);
    expect(record.decision).toBe('unsupported');
    expect(record.applied).toBe(false);
    expect(record.alternative_explanations).toEqual([]);
  });
});

describe('buildEvaluatorPacket — bounded sanitized offline evaluator packet', () => {
  it('packet is ≤16KB, carries only sanitized summary/anomaly/evidence fields, deterministic', () => {
    const secret = leakCorpus.entries[0];
    const summaries = [
      makeSummary({ traceId: 'trace-a', operation: `op ${secret.value}` }),
      makeSummary({
        traceId: 'trace-b',
        status: 'failed',
        telemetryComplete: false,
        drops: { events: 1, dropped_count: 2, by_reason: { 'queue-full': 2 }, redacted: 1, recovered: 0 },
        retries: { model_attempts: 3, retries: 2, failed_spans: 1 },
        resource: { total_value: null, numeric_count: 0, unknown_count: 2, sources: { UNKNOWN: 2 } },
      }),
    ];

    const packet = buildEvaluatorPacket(summaries);
    const bytes = Buffer.byteLength(JSON.stringify(packet), 'utf8');
    expect(bytes).toBeLessThanOrEqual(PACKET_MAX_BYTES);
    expect(PACKET_MAX_BYTES).toBeLessThanOrEqual(16 * 1024);

    // Deterministic: same input → identical output, order-independent.
    const again = buildEvaluatorPacket(summaries);
    expect(again).toEqual(packet);
    const reversed = buildEvaluatorPacket([...summaries].reverse());
    expect(reversed).toEqual(packet);

    // Only allowed top-level fields — no raw prompt/tee/record content.
    expect(Object.keys(packet).sort()).toEqual(
      [
        'generated_by',
        'limits',
        'metric_versions',
        'omitted_traces',
        'packet_version',
        'trace_count',
        'traces',
        'truncated',
      ].sort(),
    );
    const trace = packet.traces.find((t) => t.trace_id === 'trace-b');
    expect(trace).toBeTruthy();
    expect(trace.telemetry_complete).toBe(false);
    expect(trace.anomalies.length).toBeGreaterThan(0);
    expect(trace.evidence_refs.length).toBeGreaterThan(0);

    // Zero leak-corpus strings anywhere in the serialized packet.
    const serialized = JSON.stringify(packet);
    for (const entry of leakCorpus.entries) {
      for (const needle of entry.forbidden) {
        expect(serialized.includes(needle), `forbidden string leaked: ${entry.id}`).toBe(false);
      }
    }
  });

  it('stays under the byte cap on large inputs via deterministic truncation', () => {
    const summaries = [];
    for (let i = 0; i < 400; i += 1) {
      summaries.push(makeSummary({ traceId: `trace-${String(i).padStart(4, '0')}`, spanCount: 8 }));
    }
    const packet = buildEvaluatorPacket(summaries);
    const bytes = Buffer.byteLength(JSON.stringify(packet), 'utf8');
    expect(bytes).toBeLessThanOrEqual(PACKET_MAX_BYTES);
    expect(packet.truncated).toBe(true);
    expect(packet.trace_count).toBe(400);
    expect(packet.traces.length + packet.omitted_traces).toBe(400);
  });
});

describe('advisory boundary — no runtime config writes', () => {
  it('module writes only inside the observability storage root', () => {
    const root = tmpRoot();
    const before = listFilesRecursive(root);
    const store = createOptimizationStore({ root });
    store.recordOptimization(baseEntry());
    store.listOptimizations();
    const after = listFilesRecursive(root);
    // Exactly one new file, and it lives inside the given root.
    const created = after.filter((f) => !before.includes(f));
    expect(created).toEqual([path.join(root, OPTIMIZATION_STORE_FILE)]);
  });

  it('evaluation modules carry no runtime-config write path (source scan)', () => {
    for (const name of ['optimizationKnowledge.js', 'aiPacket.js']) {
      const source = fs.readFileSync(
        path.join(repoRoot, 'src/core/observability/evaluation', name),
        'utf8',
      );
      expect(source.includes('config.json')).toBe(false);
      expect(source.includes('runtimeConfig')).toBe(false);
      expect(source.includes('learning/tuning')).toBe(false);
    }
  });
});
