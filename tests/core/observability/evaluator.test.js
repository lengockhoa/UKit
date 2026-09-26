// evaluator.test.js (TASK-014, SPEC §5 DF2-FR14, §6, §8) — the AI
// evaluation lane: rebuildIndex → detectAnomalies + detectOpportunities →
// buildEvaluatorPacket → injected provider → findings.js validation →
// optimization KB `evaluation` records. P3 adaptive actuation stays
// interface-only via proposeAdaptation().
//
// No network is exercised here: the provider seam is an injected async
// function `(packetJson) → {findings:[...]}` — HTTP/UNIC transport is a
// later cycle's wiring, never this contract's.

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  runEvaluation,
  proposeAdaptation,
} from '../../../src/core/observability/evaluation/runner.js';
import { PACKET_MAX_BYTES } from '../../../src/core/observability/evaluation/aiPacket.js';
import {
  createOptimizationStore,
  OPTIMIZATION_STORE_FILE,
} from '../../../src/core/observability/evaluation/optimizationKnowledge.js';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

let seqCounter = 0;
const tmpRoots = [];

afterEach(() => {
  for (const root of tmpRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/** `root` is the observability storage root; segments live under it. */
function obsRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-eval-'));
  tmpRoots.push(root);
  return root;
}

// Canonical-envelope fact mirroring anomalies.test.js — readSegments
// validates the full envelope before serving a row.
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

/** Root span + one measured model span; identical traces share a cohort. */
function modelTrace(traceId, durationMs = 100) {
  return [
    rec({
      trace_id: traceId,
      span_id: `${traceId}-root`,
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
      monotonic_ns: (2 + durationMs) * 1e6,
      payload: { operation: 'task', duration_ms: durationMs + 2 },
    }),
  ];
}

/** Four attempt spans on one operation → retry-storm anomaly evidence. */
function retryStormTrace(traceId) {
  const records = [
    rec({
      trace_id: traceId,
      span_id: `${traceId}-root`,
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
      monotonic_ns: 500 * 1e6,
      payload: { operation: 'task', duration_ms: 500 },
    }),
  );
  return records;
}

async function seedTraces(root, recordSets) {
  const segmentsDir = path.join(root, 'segments');
  for (const records of recordSets) {
    for (const record of records) {
      // eslint-disable-next-line no-await-in-loop
      await appendRecord(segmentsDir, record);
    }
  }
}

const CLOCK = () => '2026-09-26T00:00:00.000Z';

function evaluatorConfig(overrides = {}) {
  return {
    observability: {
      stage: 'default',
      evaluator: { provider: 'stub', model: 'stub-model', timeoutMs: 200, ...overrides },
    },
  };
}

describe('runEvaluation — provider gate', () => {
  it('no evaluator config → skipped/no-provider, zero KB writes', async () => {
    const root = obsRoot();
    await seedTraces(root, [modelTrace('trace-1')]);

    const result = await runEvaluation({ root, config: {}, clock: CLOCK });
    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('no-provider');
    expect(result.kb_ids).toEqual([]);
    expect(fs.existsSync(path.join(root, OPTIMIZATION_STORE_FILE))).toBe(false);
  });

  it('configured provider without an injected function → skipped/provider_unavailable', async () => {
    const root = obsRoot();
    await seedTraces(root, [modelTrace('trace-1')]);

    const result = await runEvaluation({ root, config: evaluatorConfig(), clock: CLOCK });
    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('provider_unavailable');
  });

  it('empty segment root → skipped/no-data', async () => {
    const root = obsRoot();
    const provider = async () => ({ findings: [] });

    const result = await runEvaluation({
      root,
      config: evaluatorConfig(),
      provider,
      clock: CLOCK,
    });
    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('no-data');
  });
});

describe('runEvaluation — provider dispatch', () => {
  it('stub provider returning 2 valid findings → KB gains 2 evaluation records', async () => {
    const root = obsRoot();
    await seedTraces(root, [
      modelTrace('trace-1'),
      modelTrace('trace-2'),
      modelTrace('trace-3'),
      retryStormTrace('trace-storm'),
    ]);

    let packetJson = null;
    const provider = async (json) => {
      packetJson = json;
      return {
        findings: [
          { claim: 'retry storm dominates p95', evidence_refs: ['rec-a'], confidence: 'high' },
          { claim: 'model span on critical path', evidence_refs: ['rec-b', 'rec-c'] },
        ],
      };
    };

    const result = await runEvaluation({
      root,
      config: evaluatorConfig(),
      provider,
      clock: CLOCK,
    });

    expect(result.status).toBe('ran');
    expect(result.findings_accepted).toBe(2);
    expect(result.findings_rejected).toBe(0);
    expect(result.kb_ids).toHaveLength(2);
    expect(result.packet_bytes).toBeGreaterThan(0);
    expect(result.packet_bytes).toBeLessThanOrEqual(PACKET_MAX_BYTES);
    expect(typeof packetJson).toBe('string');

    const records = createOptimizationStore({ root }).listOptimizations();
    expect(records).toHaveLength(2);
    for (const record of records) {
      // Evaluator findings are a separate provenance layer (DF-FR02) and
      // are recorded, never promoted or applied.
      expect(record.provenance.source).toBe('evaluated_judgment');
      expect(record.decision).toBe('unsupported');
      expect(record.applied).toBe(false);
      expect(record.evidence_refs.length).toBeGreaterThan(0);
      expect(record.created_at).toBe('2026-09-26T00:00:00.000Z');
    }
    expect(records[0].hypothesis).toBe('retry storm dominates p95');
    expect(records[1].hypothesis).toBe('model span on critical path');
  });

  it('malformed finding (missing evidence_refs) is rejected; KB untouched by it', async () => {
    const root = obsRoot();
    await seedTraces(root, [modelTrace('trace-1')]);

    const provider = async () => ({
      findings: [
        { claim: 'no evidence here' }, // rejected: missing evidence_refs
        { claim: 'real one', evidence_refs: ['rec-x'], confidence: 'medium' },
      ],
    });

    const result = await runEvaluation({
      root,
      config: evaluatorConfig(),
      provider,
      clock: CLOCK,
    });

    expect(result.status).toBe('ran');
    expect(result.findings_accepted).toBe(1);
    expect(result.findings_rejected).toBe(1);

    const records = createOptimizationStore({ root }).listOptimizations();
    expect(records).toHaveLength(1);
    expect(records[0].hypothesis).toBe('real one');
  });

  it('provider hanging past timeoutMs → degraded/provider_timeout', async () => {
    const root = obsRoot();
    await seedTraces(root, [modelTrace('trace-1')]);

    const provider = () => new Promise(() => {}); // never settles

    const result = await runEvaluation({
      root,
      config: evaluatorConfig({ timeoutMs: 30 }),
      provider,
      clock: CLOCK,
    });

    expect(result.status).toBe('degraded');
    expect(result.reason).toBe('provider_timeout');
    expect(result.findings_accepted).toBe(0);
    expect(result.kb_ids).toEqual([]);
    expect(fs.existsSync(path.join(root, OPTIMIZATION_STORE_FILE))).toBe(false);
  });

  it('provider throwing → degraded/provider_error', async () => {
    const root = obsRoot();
    await seedTraces(root, [modelTrace('trace-1')]);

    const provider = async () => {
      throw new Error('boom');
    };

    const result = await runEvaluation({
      root,
      config: evaluatorConfig(),
      provider,
      clock: CLOCK,
    });

    expect(result.status).toBe('degraded');
    expect(result.reason).toBe('provider_error');
  });
});

describe('runEvaluation — packet composition', () => {
  it('packet carries summaries + anomalies + opportunities, bounded and deterministic', async () => {
    const root = obsRoot();
    await seedTraces(root, [
      modelTrace('trace-1'),
      modelTrace('trace-2'),
      modelTrace('trace-3'),
      retryStormTrace('trace-storm'),
    ]);

    const packets = [];
    const provider = async (json) => {
      packets.push(JSON.parse(json));
      return { findings: [] };
    };
    const opts = { root, config: evaluatorConfig(), provider, clock: CLOCK };

    const first = await runEvaluation(opts);
    const second = await runEvaluation(opts);
    expect(first.status).toBe('ran');
    expect(second.status).toBe('ran');

    const packet = packets[0];
    // Deterministic: identical retained data → byte-identical packets.
    expect(packets[1]).toEqual(packet);
    expect(first.packet_bytes).toBeLessThanOrEqual(PACKET_MAX_BYTES);

    expect(packet.traces).toHaveLength(4);
    expect(Array.isArray(packet.anomalies)).toBe(true);
    expect(packet.anomalies.length).toBeGreaterThan(0);
    expect(Array.isArray(packet.opportunities)).toBe(true);
    expect(packet.opportunities.length).toBeGreaterThan(0);
    expect(packet.omitted_sections).toEqual([]);
    // Trace-level anomaly codes stay alongside the derived anomaly list.
    const storm = packet.traces.find((t) => t.trace_id === 'trace-storm');
    const codes = storm.anomalies.map((a) => a.code);
    expect(codes).toContain('retries');
    expect(codes).toContain('failed_spans');
  });
});

describe('proposeAdaptation — P3 interface-only seam', () => {
  it('returns unsupported and never applies, with or without a KB root', () => {
    const bare = proposeAdaptation();
    expect(bare.status).toBe('unsupported');
    expect(typeof bare.reason).toBe('string');

    const root = obsRoot();
    const result = proposeAdaptation({ root, clock: CLOCK, proposal: 'lower retry ceiling' });
    expect(result.status).toBe('unsupported');

    const records = createOptimizationStore({ root }).listOptimizations();
    expect(records).toHaveLength(1);
    expect(records[0].decision).toBe('unsupported');
    expect(records[0].applied).toBe(false);
    expect(records[0].hypothesis).toBe('lower retry ceiling');
  });
});
