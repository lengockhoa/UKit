// @test-serial: it asserts a wall-clock limit of a few hundred ms
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { resolveStage, resolveSampling, resetSamplingConfigInvalid } from '../../../src/core/observability/emit/config.js';
import { readSegments } from '../../../src/core/observability/segments/readSegments.js';
import { sanitizeObserved } from '../../../src/core/observability/privacy/sanitizeObserved.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');
const benchPath = path.join(repoRoot, 'scripts/bench/data-foundation.mjs');

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rec-'));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function rec(sequence, overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-rec',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-rec',
    session_id: 'session-rec',
    project_ref: 'project-rec',
    boot_id: 'boot-A',
    writer_id: 'writer-A',
    sequence,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: sequence * 1_000_000,
    importance: 'normal',
    privacy_class: 'private',
    payload: { operation: 'task' },
    ...overrides,
  };
}

const STAGED = { observability: { stage: 'default' } };

async function collect(root) {
  const records = [];
  const it = readSegments(root);
  for await (const r of it) records.push(r);
  return { records, coverage: it.coverage, ok: it.ok };
}

describe('recorder — bounded emit, spans, stage gate, deadline flush', () => {
  it('stage off (default when config absent) drops everything, writes nothing, never throws', async () => {
    // resolveStage: absence and malformed values resolve to 'off' — a bad
    // config can never promote the recorder.
    expect(resolveStage()).toBe('off');
    expect(resolveStage({})).toBe('off');
    expect(resolveStage({ observability: 'nope' })).toBe('off');
    expect(resolveStage({ observability: { stage: 'bogus' } })).toBe('off');
    expect(resolveStage({ observability: { stage: 'off' } })).toBe('off');
    expect(resolveStage({ observability: { stage: 'shadow' } })).toBe('shadow');
    expect(resolveStage({ observability: { stage: 'canary' } })).toBe('canary');
    expect(resolveStage({ observability: { stage: 'default' } })).toBe('default');

    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: {} });
    for (const bad of [null, undefined, 'x', 42, rec(1)]) {
      const r = recorder.emit(bad);
      expect(r).toEqual({ status: 'dropped', reason: 'stage-off' });
    }
    const flush = await recorder.flush({ deadlineMs: 100 });
    expect(flush.status).toBe('ok');
    expect(flush.written).toBe(0);
    expect(fs.existsSync(root)).toBe(false);
    const health = recorder.health();
    expect(health.stage).toBe('off');
    expect(health.dropped_stage_off).toBe(5);
    expect(health.accepted).toBe(0);
  });

  it('kill switch: flipping observability.stage to off stops intake immediately', async () => {
    const config = { observability: { stage: 'default' } };
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config });
    expect(recorder.emit(rec(1)).status).toBe('accepted');
    config.observability.stage = 'off';
    expect(recorder.emit(rec(2))).toEqual({ status: 'dropped', reason: 'stage-off' });
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('ok');
    expect(flush.written).toBe(1);
    const { records } = await collect(root);
    expect(records.map((r) => r.sequence)).toEqual([1]);
  });

  it('corpus records flow emit → sanitize → queue → batched write → readSegments identical', async () => {
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    const inputs = corpus.traces.flatMap((t) => t.records);
    expect(inputs.length).toBeGreaterThan(0);

    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: STAGED });
    for (const r of inputs) {
      expect(recorder.emit(r).status).toBe('accepted');
    }
    const flush = await recorder.flush({ deadlineMs: 30_000 });
    expect(flush.status).toBe('ok');
    expect(flush.written).toBe(inputs.length);
    expect(flush.remaining).toBe(0);

    const { records: stored, ok } = await collect(root);
    expect(ok).toBe(true);
    // The accepted set is the sanitized form of each input — identical content,
    // in emit order (single writer → ascending sequence).
    const expected = inputs.map((r) => {
      const clean = sanitizeObserved(r);
      expect(clean.ok).toBe(true);
      return clean.record;
    });
    expect(stored).toEqual(expected);
    const sequences = stored.map((r) => r.sequence);
    expect(sequences).toEqual([...sequences].sort((a, b) => a - b));
    expect(new Set(stored.map((r) => r.writer_id)).size).toBe(1);
  });

  it('queue overflow drops oldest + reports the drop; writer failure is typed and non-fatal', async () => {
    const root = path.join(tmp(), 'segments');
    let failWrites = false;
    const writer = async () => (failWrites ? { ok: false, reason: 'disk_full' } : { ok: true });
    const recorder = createRecorder({
      root,
      config: { observability: { stage: 'canary' } },
      queueSize: 2,
      writer,
    });

    const t0 = process.hrtime.bigint();
    expect(recorder.emit(rec(1)).status).toBe('accepted');
    expect(recorder.emit(rec(2)).status).toBe('accepted');
    const third = recorder.emit(rec(3));
    const emitMs = Number(process.hrtime.bigint() - t0) / 1e6;
    // Queue at bound: oldest queued record is evicted (counted), emit reports
    // the loss to the caller and never blocks on IO.
    expect(third.status).toBe('dropped');
    expect(third.reason).toBe('queue-full');
    expect(emitMs).toBeLessThan(100);
    expect(recorder.health().dropped_oldest).toBe(1);

    failWrites = true;
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('error');
    expect(flush.reason).toBe('disk_full');
    expect(recorder.health().write_failures).toBe(1);

    // The user task continues: emit/flush keep working after a writer failure.
    failWrites = false;
    expect(recorder.emit(rec(4)).status).toBe('accepted');
    const retry = await recorder.flush({ deadlineMs: 5000 });
    expect(retry.status).toBe('ok');
    expect(retry.written).toBe(2);
  });

  it('flush returns partial before the deadline against a slow writer; no sync fs anywhere', async () => {
    const writeFileSyncSpy = vi.spyOn(fs, 'writeFileSync');
    const appendFileSyncSpy = vi.spyOn(fs, 'appendFileSync');
    const mkdirSyncSpy = vi.spyOn(fs, 'mkdirSync');
    try {
      const root = path.join(tmp(), 'segments');
      // Injected 10s-latency write — unref'd so the timer cannot hold the loop.
      const writer = () =>
        new Promise((resolve) => {
          const t = setTimeout(() => resolve({ ok: true }), 10_000);
          if (t.unref) t.unref();
        });
      const recorder = createRecorder({ root, config: STAGED, writer });
      recorder.emit(rec(1));
      recorder.emit(rec(2));
      recorder.emit(rec(3));

      const t0 = Date.now();
      const flush = await recorder.flush({ deadlineMs: 50 });
      const elapsed = Date.now() - t0;
      expect(flush.status).toBe('partial');
      expect(flush.reason).toBe('deadline');
      expect(elapsed).toBeLessThan(5000);
      expect(flush.remaining).toBeGreaterThan(0);
      expect(writeFileSyncSpy).not.toHaveBeenCalled();
      expect(appendFileSyncSpy).not.toHaveBeenCalled();
      expect(mkdirSyncSpy).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('model.completed without host usage is stamped UNKNOWN — never fabricated counts', async () => {
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: STAGED });
    const blind = rec(1, {
      semantic_name: 'model.completed',
      payload: { attempt_index: 0, duration_ms: 120 },
    });
    const reported = rec(2, {
      semantic_name: 'model.completed',
      payload: {
        attempt_index: 1,
        duration_ms: 90,
        resource: { value: 512, source: 'PROVIDER' },
      },
    });
    expect(recorder.emit(blind).status).toBe('accepted');
    expect(recorder.emit(reported).status).toBe('accepted');
    await recorder.flush({ deadlineMs: 5000 });

    const { records } = await collect(root);
    expect(records[0].payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
    // A host-reported value passes through untouched.
    expect(records[1].payload.resource).toEqual({ value: 512, source: 'PROVIDER' });
  });

  it('startSpan/endSpan emit linked execution records with measured duration', async () => {
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: STAGED });
    const span = recorder.startSpan('trace-x', 'task');
    expect(span.trace_id).toBe('trace-x');
    expect(typeof span.span_id).toBe('string');
    recorder.endSpan(span, 'completed');
    recorder.endSpan(span, 'completed'); // double-end is a no-op
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.written).toBe(2);

    const { records } = await collect(root);
    expect(records[0].semantic_name).toBe('execution.started');
    expect(records[1].semantic_name).toBe('execution.completed');
    expect(records[1].trace_id).toBe('trace-x');
    expect(records[1].span_id).toBe(span.span_id);
    expect(records[1].execution_id).toBe(span.execution_id);
    expect(typeof records[1].payload.duration_ms).toBe('number');
    expect(records[1].payload.duration_ms).toBeGreaterThanOrEqual(0);
  });

  it('bench --recorder exits 0 with accepted/dropped/p95 summary; --analytics rebuilds', () => {
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    const expectedRecords = corpus.traces.flatMap((t) => t.records).length;
    const run = spawnSync(process.execPath, [benchPath, '--recorder'], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(run.stdout).toMatch(new RegExp(`"accepted": ${expectedRecords}`));
    expect(run.stdout).toMatch(/"dropped": 0/);
    expect(run.stdout).toMatch(/"p95"/);
    expect(run.stdout).toMatch(/"flush_status": "ok"/);

    const analytics = spawnSync(process.execPath, [benchPath, '--analytics'], { encoding: 'utf8' });
    expect(analytics.status).toBe(0);
    const report = JSON.parse(analytics.stdout);
    expect(report.bench).toBe('analytics');
    expect(report.equivalent_to_direct).toBe(true);
    expect(report.coverage.traces).toBe(corpus.traces.length);
  });
});

// --- TASK-002 (DF2-FR02): deterministic, config-driven sampling ---------

function recIds(n, prefix = 'rec') {
  return Array.from({ length: n }, (_, i) => `${prefix}-${i}`);
}

// Reference reimplementation of the seeded bucket decider in recorder.js —
// murmur-like hash, bucket = h % 10000, keep iff bucket < round(rate*10000).
function bucket(recordId, seed) {
  let h = (seed >>> 0) ^ recordId.length;
  for (let i = 0; i < recordId.length; i++) {
    h = Math.imul(h ^ recordId.charCodeAt(i), 0x5bd1e995);
    h ^= h >>> 13;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) % 10000;
}

function samplingConfig(rates, policy_version = 'v1-test') {
  return { observability: { stage: 'default', sampling: { policy_version, rates } } };
}

describe('recorder — sampling policy (DF2-FR02)', () => {
  // resolveSampling's malformed-config latch is a one-shot per BOOT (a
  // process-level flag by design); each test here is its own boot.
  beforeEach(() => resetSamplingConfigInvalid());
  it('rate 0.5 on low drops ~50% deterministically; same seed → same drops', async () => {
    const ids = recIds(200);
    const records = ids.map((id, i) => rec(i + 1, { record_id: id, importance: 'low' }));
    const seed = 42;
    const written = [];
    const writer = async (r) => { written.push(r); return { ok: true }; };
    const recorder = createRecorder({
      root: path.join(tmp(), 'segments'),
      config: samplingConfig({ low: 0.5 }),
      writer,
      samplingSeed: seed,
    });

    let dropped = 0;
    for (const record of records) if (recorder.emit(record).status === 'dropped') dropped += 1;

    const expectedDrop = ids.filter((id) => bucket(id, seed) >= 5000).length;
    expect(dropped).toBe(expectedDrop);
    expect(dropped).toBeGreaterThan(60);
    expect(dropped).toBeLessThan(140);
    expect(recorder.health().dropped_sampled).toBe(expectedDrop);
    const droppedId = ids.find((id) => bucket(id, seed) >= 5000);
    expect(recorder.emit(rec(999, { record_id: droppedId, importance: 'low' })))
      .toEqual({ status: 'dropped', reason: 'sampled-out' });

    // Determinism: a second recorder at the same seed drops the same ids.
    const recorder2 = createRecorder({
      root: path.join(tmp(), 'segments'),
      config: samplingConfig({ low: 0.5 }),
      writer: async () => ({ ok: true }),
      samplingSeed: seed,
    });
    const drops2 = records.map((record) => recorder2.emit(record).status);
    expect(drops2.filter((s) => s === 'dropped').length).toBe(expectedDrop);

    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('ok');
    const kept = written.filter((r) => r.semantic_name !== 'telemetry.dropped');
    expect(kept.length).toBe(200 - expectedDrop);
    for (const record of kept) {
      expect(record.sampling).toEqual({ policy_version: 'v1-test', rate: 0.5 });
    }
  });

  it('critical is never sampled: rates.critical 0 still admits every critical record', async () => {
    const written = [];
    const writer = async (r) => { written.push(r); return { ok: true }; };
    const recorder = createRecorder({
      root: path.join(tmp(), 'segments'),
      config: samplingConfig({ low: 0, normal: 0, high: 0, critical: 0 }),
      writer,
      samplingSeed: 7,
    });
    for (let i = 1; i <= 50; i++) {
      expect(recorder.emit(rec(i, { importance: 'critical' })).status).toBe('accepted');
    }
    for (let i = 51; i <= 60; i++) {
      expect(recorder.emit(rec(i)).status).toBe('dropped');
    }
    expect(recorder.health().dropped_sampled).toBe(10);
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('ok');
    const kept = written.filter((r) => r.semantic_name !== 'telemetry.dropped');
    expect(kept.length).toBe(50);
    expect(kept.every((r) => r.importance === 'critical')).toBe(true);
    // The stamp reports the effective rate — critical is kept at certainty.
    expect(kept.every((r) => r.sampling?.rate === 1)).toBe(true);
  });

  it("malformed sampling:{rates:'nope'} → sampling off, CONFIG_INVALID counted once per boot, records still queued", async () => {
    const written = [];
    const badConfig = { observability: { stage: 'default', sampling: { policy_version: 'v1-test', rates: 'nope' } } };
    expect(resolveSampling(badConfig)).toBeNull();
    expect(resolveSampling({ observability: { sampling: { rates: { low: 0.5 } } } })).toBeNull(); // no policy_version
    expect(resolveSampling({ observability: { sampling: { policy_version: 'v', rates: { bogus: 0.5 } } } })).toBeNull(); // unknown level
    expect(resolveSampling({ observability: { sampling: { policy_version: 'v', rates: { low: 1.5 } } } })).toBeNull(); // out of range
    expect(resolveSampling(STAGED)).toBeNull(); // absent → off, no flag
    const recorder = createRecorder({
      root: path.join(tmp(), 'segments'),
      config: badConfig,
      writer: async (r) => { written.push(r); return { ok: true }; },
    });
    for (let i = 1; i <= 5; i++) expect(recorder.emit(rec(i)).status).toBe('accepted');
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('ok');
    const flagged = written.filter((r) => r.semantic_name === 'telemetry.dropped');
    expect(flagged.length).toBe(1);
    expect(flagged[0].payload.reason_code).toBe('CONFIG_INVALID');
    expect(flagged[0].payload.dropped_count).toBe(1);
    expect(written.filter((r) => r.semantic_name !== 'telemetry.dropped').length).toBe(5);
    // One-shot per boot: a second flush does not re-emit the flag.
    await recorder.flush({ deadlineMs: 5000 });
    expect(written.filter((r) => r.semantic_name === 'telemetry.dropped').length).toBe(1);
  });

  it('emitted records carry sampling:{policy_version,rate}; missing rates default to 1.0', async () => {
    const written = [];
    const recorder = createRecorder({
      root: path.join(tmp(), 'segments'),
      config: samplingConfig({ normal: 1 }),
      writer: async (r) => { written.push(r); return { ok: true }; },
      samplingSeed: 1,
    });
    expect(recorder.emit(rec(1)).status).toBe('accepted');
    expect(recorder.emit(rec(2, { importance: 'high' })).status).toBe('accepted');
    await recorder.flush({ deadlineMs: 5000 });
    expect(written[0].sampling).toEqual({ policy_version: 'v1-test', rate: 1 });
    expect(written[1].sampling).toEqual({ policy_version: 'v1-test', rate: 1 });
  });

  it('no observability.sampling key → no sampling, no stamp, no self-records', async () => {
    const written = [];
    const recorder = createRecorder({
      root: path.join(tmp(), 'segments'),
      config: STAGED,
      writer: async (r) => { written.push(r); return { ok: true }; },
    });
    for (let i = 1; i <= 10; i++) expect(recorder.emit(rec(i)).status).toBe('accepted');
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.written).toBe(10);
    expect(written.every((r) => r.sampling === undefined)).toBe(true);
    expect(written.some((r) => r.semantic_name === 'telemetry.dropped')).toBe(false);
    expect(recorder.health().dropped_sampled).toBe(0);
  });

  it('sampled drops aggregate into one telemetry.dropped{SAMPLED_OUT} self-record per flush', async () => {
    const written = [];
    const recorder = createRecorder({
      root: path.join(tmp(), 'segments'),
      config: samplingConfig({ normal: 0 }),
      writer: async (r) => { written.push(r); return { ok: true }; },
      samplingSeed: 3,
    });
    for (let i = 1; i <= 4; i++) {
      expect(recorder.emit(rec(i))).toEqual({ status: 'dropped', reason: 'sampled-out' });
    }
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('ok');
    const aggregates = written.filter((r) => r.semantic_name === 'telemetry.dropped');
    expect(aggregates.length).toBe(1);
    expect(aggregates[0].payload.reason_code).toBe('SAMPLED_OUT');
    expect(aggregates[0].payload.dropped_count).toBe(4);
    // The aggregate is never recursively sampled: it persists at rate 0.
    expect(aggregates[0].sampling).toEqual({ policy_version: 'v1-test', rate: 0 });
    // Second flush after more drops carries only the new count.
    recorder.emit(rec(5));
    recorder.emit(rec(6));
    await recorder.flush({ deadlineMs: 5000 });
    expect(written.filter((r) => r.semantic_name === 'telemetry.dropped').length).toBe(2);
    expect(written.filter((r) => r.semantic_name === 'telemetry.dropped')[1].payload.dropped_count).toBe(2);
  });
});
