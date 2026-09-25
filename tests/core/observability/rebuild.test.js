import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { summarizeTrace } from '../../../src/core/observability/analytics/summary.js';
import { rebuildIndex } from '../../../src/core/observability/analytics/rebuild.js';
import {
  renderStoreDigest,
  digestStoreHash,
  STORE_DIGEST_MAX_BYTES,
} from '../../../src/core/observability/analytics/storeDigest.js';
import { cohortize } from '../../../src/core/observability/analytics/cohorts.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rebuild-'));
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

function spanPair({ traceId = 'trace-A', spanId, parentSpanId = null, family = 'tool', status = 'completed', startMs, endMs, payload = {} }) {
  return [
    rec({
      semantic_name: `${family}.started`,
      trace_id: traceId,
      span_id: spanId,
      parent_span_id: parentSpanId,
      monotonic_ns: startMs * 1e6,
      payload: { ...payload },
    }),
    rec({
      semantic_name: `${family}.${status}`,
      trace_id: traceId,
      span_id: spanId,
      parent_span_id: parentSpanId,
      monotonic_ns: endMs * 1e6,
      payload: { duration_ms: endMs - startMs, ...payload },
    }),
  ];
}

async function writeCorpus(root) {
  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  const inputs = corpus.traces.flatMap((t) => t.records);
  const recorder = createRecorder({ root, config: { observability: { stage: 'default' } } });
  for (const r of inputs) expect(recorder.emit(r).status).toBe('accepted');
  const flush = await recorder.flush({ deadlineMs: 30_000 });
  expect(flush.status).toBe('ok');
  return { corpus, inputs };
}

describe('store digest — deterministic rebuild vs canonical facts', () => {
  it('two rebuilds over a recorder-written store produce a byte-identical digest hash', async () => {
    const root = path.join(tmp(), 'segments');
    const { corpus, inputs } = await writeCorpus(root);

    const first = await rebuildIndex(root);
    const second = await rebuildIndex(root);

    const hashA = digestStoreHash(first);
    const hashB = digestStoreHash(second);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
    // Byte-identity of summaries/coverage, not just shape equality.
    expect(JSON.stringify(second.summaries)).toBe(JSON.stringify(first.summaries));
    expect(JSON.stringify(second.coverage)).toBe(JSON.stringify(first.coverage));
    expect(first.coverage.records_read).toBe(inputs.length);
    expect(first.summaries).toHaveLength(corpus.traces.length);
  });

  it('digest hash is stable over canonical serialization (sorted traces, stable key order)', async () => {
    const root = path.join(tmp(), 'segments');
    await writeCorpus(root);
    const result = await rebuildIndex(root);
    // Re-deriving from the same result object twice must be byte-identical.
    expect(digestStoreHash(result)).toBe(digestStoreHash(result));
    // Shuffled summary input order still hashes identically — canonical
    // serialization sorts traces, it does not trust input order.
    const shuffled = {
      ...result,
      summaries: result.summaries.slice().reverse(),
    };
    expect(digestStoreHash(shuffled)).toBe(digestStoreHash(result));
  });
});

describe('cohorts — UNKNOWN buckets and denominators', () => {
  it('a trace with no provider usage lands in a token_source=UNKNOWN cohort with denominators, never a 0-token row', () => {
    const records = [
      rec({ semantic_name: 'execution.started', span_id: 'span-root', monotonic_ns: 0, payload: {} }),
      // model span ends with no resource field at all → no usage reported.
      ...spanPair({ spanId: 'span-m1', parentSpanId: 'span-root', family: 'model', startMs: 5, endMs: 60, payload: { attempt_index: 1 } }),
      rec({ semantic_name: 'execution.completed', span_id: 'span-root', monotonic_ns: 70 * 1e6, payload: { duration_ms: 70 } }),
    ];
    const summary = summarizeTrace(records);
    const cohorts = cohortize([summary]);

    const keys = [...cohorts.keys()];
    expect(keys.some((k) => k.includes('token_source=UNKNOWN'))).toBe(true);
    const unknown = [...cohorts.values()].find((c) => c.token_source === 'UNKNOWN');
    expect(unknown).toBeDefined();
    expect(unknown.count).toBeGreaterThanOrEqual(1);
    expect(unknown.denominators.records).toBeGreaterThan(0);
    expect(unknown.denominators.traces).toBe(1);
    // No zero-token aggregate row: numeric token total stays null.
    expect(unknown.aggregates.resource_total).toBeNull();
    expect(unknown.aggregates.resource_numeric).toBe(0);
  });
});

describe('coverage gaps — truncated tail and quarantine flow into digest and cohorts', () => {
  it('coverage gaps appear in the store digest and cohort denominators', async () => {
    const root = path.join(tmp(), 'segments');

    // A valid trace with one never-closed span (open span → incomplete).
    const openTrace = [
      rec({ semantic_name: 'execution.started', trace_id: 'trace-open', span_id: 'span-o', monotonic_ns: 0, payload: {} }),
      rec({ semantic_name: 'tool.started', trace_id: 'trace-open', span_id: 'span-t', parent_span_id: 'span-o', monotonic_ns: 10 * 1e6, payload: { tool: 't' } }),
      rec({ semantic_name: 'execution.completed', trace_id: 'trace-open', span_id: 'span-o', monotonic_ns: 50 * 1e6, payload: { duration_ms: 50 } }),
    ];
    for (const r of openTrace) {
      const res = await appendRecord(root, r);
      expect(res.ok).toBe(true);
    }

    // Corrupt line inside the active segment (newline-terminated so it is
    // a corrupt line, not a partial tail).
    const activePath = path.join(root, 'active.jsonl');
    fs.appendFileSync(activePath, '{"record_type":"fact",not-json\n');
    // Partial tail: hard-kill fragment with no trailing newline.
    fs.appendFileSync(activePath, '{"record_type":"fact","semantic_name":"execution.star');

    // Sealed segment whose meta checksum lies → quarantined, never served.
    const sealedName = 'seg-000001-boot-A-writer-A.jsonl';
    fs.writeFileSync(path.join(root, sealedName), `${JSON.stringify(openTrace[0])}\n`);
    fs.writeFileSync(path.join(root, 'seg-000001-boot-A-writer-A.meta.json'), JSON.stringify({ checksum: 'sha256:deadbeef' }));

    const result = await rebuildIndex(root);
    expect(result.ok).toBe(false);
    expect(result.coverage.corrupt_lines).toBeGreaterThanOrEqual(1);
    expect(result.coverage.partial_tail_bytes).toBeGreaterThan(0);
    expect(result.coverage.quarantined_segments).toBe(1);

    const digest = renderStoreDigest(result);
    for (const needle of ['corrupt_lines', 'partial_tail_bytes', 'quarantined', 'untraced_records']) {
      expect(digest).toContain(needle);
    }
    expect(digest).toContain('ok: false');

    const cohorts = cohortize(result.summaries);
    expect(cohorts.size).toBeGreaterThan(0);
    let openSpans = 0;
    let incomplete = 0;
    for (const cohort of cohorts.values()) {
      openSpans += cohort.coverage.open_spans;
      if (cohort.telemetry === 'incomplete') incomplete += 1;
    }
    expect(openSpans).toBeGreaterThan(0);
    expect(incomplete).toBeGreaterThan(0);
  });
});

describe('renderStoreDigest — bounded and deterministic', () => {
  function fakeSummary(traceId, spanCount) {
    return {
      trace_id: traceId,
      spans: Array.from({ length: spanCount }, (_, i) => ({
        span_id: `sp-${i}`, parent_span_id: null, family: 'tool', operation: 'op',
        status: 'completed', attempt_index: null, start_ns: i * 1e6, end_ns: (i + 1) * 1e6,
        duration_ms: 1, start_record_id: `r${i}`, end_record_id: `r${i}b`,
      })),
      telemetry_complete: true,
      coverage: { records: spanCount * 2, records_with_trace: spanCount * 2, spans: spanCount, open_spans: 0, orphan_spans: 0, duplicate_ends: 0, trace_ids: 1 },
      metric_version: 'df-m1',
    };
  }

  it('renders byte-identical output twice and stays bounded with an explicit truncation marker', () => {
    const result = {
      summaries: [fakeSummary('trace-1', 3), fakeSummary('trace-2', 5)],
      coverage: { records_read: 16, untraced_records: 0, traces: 2, expired_segments: 0, quarantined_segments: 0, corrupt_lines: 0, partial_tail_bytes: 0, cursor_missed: false, degraded: [] },
      ok: true,
    };
    const a = renderStoreDigest(result);
    const b = renderStoreDigest(result);
    expect(a).toBe(b);
    expect(Buffer.byteLength(a, 'utf8')).toBeLessThanOrEqual(STORE_DIGEST_MAX_BYTES);

    // Oversized store: output is capped and truncation is explicit.
    const big = {
      ...result,
      summaries: Array.from({ length: 5000 }, (_, i) => fakeSummary(`trace-${String(i).padStart(5, '0')}`, 2)),
      coverage: { ...result.coverage, records_read: 20000, traces: 5000 },
    };
    const capped = renderStoreDigest(big);
    expect(Buffer.byteLength(capped, 'utf8')).toBeLessThanOrEqual(STORE_DIGEST_MAX_BYTES);
    expect(capped).toContain('truncated');
  });
});

describe('untraced records — counted, never grouped', () => {
  it('records lacking trace_id surface as untraced_records and never as a phantom trace or cohort', async () => {
    const root = path.join(tmp(), 'segments');
    const good = [
      rec({ semantic_name: 'execution.started', trace_id: 'trace-good', span_id: 'span-g', monotonic_ns: 0, payload: {} }),
      rec({ semantic_name: 'execution.completed', trace_id: 'trace-good', span_id: 'span-g', monotonic_ns: 30 * 1e6, payload: { duration_ms: 30 } }),
      // Untraced facts: trace_id absent entirely.
      rec({ semantic_name: 'cache.hit', trace_id: undefined, span_id: undefined, parent_span_id: undefined, payload: { seam: 'prompt' } }),
      rec({ semantic_name: 'cache.miss', trace_id: null, span_id: undefined, parent_span_id: undefined, payload: { seam: 'prompt' } }),
      rec({ semantic_name: 'telemetry.dropped', trace_id: '', span_id: undefined, parent_span_id: undefined, payload: { reason_code: 'RATE_LIMITED', dropped_count: 2 } }),
    ];
    for (const r of good) {
      const res = await appendRecord(root, r);
      expect(res.ok).toBe(true);
    }

    const result = await rebuildIndex(root);
    expect(result.coverage.untraced_records).toBe(3);
    expect(result.summaries).toHaveLength(1);
    expect(result.summaries[0].trace_id).toBe('trace-good');

    const digest = renderStoreDigest(result);
    expect(digest).toContain('untraced_records');
    // No phantom trace named ''/undefined/null appears in the digest.
    expect(digest).not.toContain('trace_id: ');
    expect(digest).not.toMatch(/trace-?undefined|null,/);

    const cohorts = cohortize(result.summaries);
    expect([...cohorts.keys()].every((k) => typeof k === 'string' && k.length > 0)).toBe(true);
  });
});
