import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import { renderTraceDigest } from '../../../src/core/observability/analytics/digest.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

const DIGEST_BYTE_CAP = 8 * 1024;

let seqCounter = 0;

function rec(overrides = {}) {
  const sequence = ++seqCounter;
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-digest',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-digest',
    session_id: 'session-digest',
    project_ref: 'project-digest',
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

// A large trace: one open parent with many sequential tool spans — the
// worst-case input for digest size.
function bigTrace(spanCount) {
  const records = [
    rec({ semantic_name: 'execution.started', span_id: 'span-root', monotonic_ns: 0, payload: { operation: 'task' } }),
  ];
  for (let i = 0; i < spanCount; i += 1) {
    const startMs = i * 10;
    records.push(
      rec({
        semantic_name: 'tool.started',
        span_id: `span-t${i}`, parentSpanId: 'span-root',
        monotonic_ns: startMs * 1e6,
        payload: { tool: `tool-${i}` },
      }),
      rec({
        semantic_name: 'tool.completed',
        span_id: `span-t${i}`, parentSpanId: 'span-root',
        monotonic_ns: (startMs + 9) * 1e6,
        payload: { tool: `tool-${i}`, duration_ms: 9 },
      }),
    );
  }
  records.push(
    rec({ semantic_name: 'execution.completed', span_id: 'span-root', monotonic_ns: spanCount * 10 * 1e6, payload: { duration_ms: spanCount * 10 } }),
  );
  return records;
}

describe('renderTraceDigest — bounded, deterministic, drill-down refs', () => {
  it('digest stays under the 8KB cap on the largest corpus-scale trace and is byte-stable', () => {
    const records = bigTrace(500);
    const summary = summarizeTrace(records);
    const digest1 = renderTraceDigest(summary, { records });
    const digest2 = renderTraceDigest(summary, { records });

    expect(digest1).toBe(digest2);
    expect(Buffer.byteLength(digest1, 'utf8')).toBeLessThanOrEqual(DIGEST_BYTE_CAP);
    // Truncation is explicit, never silent.
    expect(digest1).toContain('truncated');
  });

  it('digest follows the AI reading order summary → anomalies → digest → evidence', () => {
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    const trace = corpus.traces.find((t) => t.scenario === 'dropped');
    const summary = summarizeTrace(trace.records);
    const digest = renderTraceDigest(summary, { records: trace.records });

    const order = ['## summary', '## anomalies', '## digest', '## evidence'];
    const positions = order.map((h) => digest.indexOf(h));
    for (const pos of positions) expect(pos).toBeGreaterThanOrEqual(0);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('digest carries drill-down record refs and explicit unknowns', () => {
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    const trace = corpus.traces.find((t) => t.scenario === 'failure');
    const summary = summarizeTrace(trace.records);
    const digest = renderTraceDigest(summary, { records: trace.records });

    // Explicit unknowns: host-blind resource and sub-minimum percentiles are
    // rendered as unknown, never as 0 or a fabricated number.
    expect(digest).toContain('unknown');
    expect(digest).not.toMatch(/hit_rate: 0(\.0+)?\b/);
    // Drill-down refs: real record IDs from the trace appear in evidence.
    const refIds = trace.records.map((r) => r.record_id);
    expect(refIds.some((id) => digest.includes(id))).toBe(true);
    expect(digest).toContain(trace.trace_id);
    expect(Buffer.byteLength(digest, 'utf8')).toBeLessThanOrEqual(DIGEST_BYTE_CAP);
  });

  it('digest marks incomplete telemetry instead of hiding it', () => {
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    const trace = corpus.traces.find((t) => t.scenario === 'dropped');
    const summary = summarizeTrace(trace.records);
    const digest = renderTraceDigest(summary, { records: trace.records });

    expect(summary.telemetry_complete).toBe(false);
    expect(digest).toContain('telemetry_complete: false');
    expect(digest).toContain('QUEUE_OVERFLOW');
  });
});
