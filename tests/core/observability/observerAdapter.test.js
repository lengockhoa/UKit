import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { sanitizeObserved } from '../../../src/core/observability/privacy/sanitizeObserved.js';
import { adaptHookTelemetryEvent } from '../../../src/core/observability/adapters/hookTelemetryAdapter.js';
import { createAdapterContext } from '../../../src/core/observability/adapters/common.js';

import { readSegments } from '../../../src/core/observability/segments/readSegments.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const benchPath = path.join(repoRoot, 'scripts/bench/recorder-overhead.mjs');

const tmpRoots = [];
function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-obs-'));
  tmpRoots.push(dir);
  return dir;
}
afterEach(() => {
  while (tmpRoots.length) fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
});

const STAGED = { observability: { stage: 'default' } };

// Row shaped exactly like buildTimingRow output (hook-telemetry.mjs v1).
function hookRow(overrides = {}) {
  return {
    v: 1,
    ts: Date.UTC(2026, 0, 1, 0, 0, 10),
    hookEvent: 'PostToolUse',
    toolName: 'Edit',
    toolUseId: 'toolu_01ABC',
    hook: 'post-tool-use/record-execution',
    elapsedMs: 42,
    outcome: 'ok',
    stageMs: 7,
    ...overrides,
  };
}

async function collect(root) {
  const records = [];
  const it = readSegments(root);
  for await (const r of it) records.push(r);
  return { records, coverage: it.coverage, ok: it.ok };
}

describe('hookTelemetryAdapter — observer seam (G-b)', () => {
  it('case 1: hook-telemetry row round-trips adapter → emit → flush → readSegments; owner event untouched', async () => {
    const event = hookRow();
    const frozen = JSON.parse(JSON.stringify(event));

    const record = adaptHookTelemetryEvent(event);
    expect(record).not.toBeNull();
    expect(event).toEqual(frozen); // owner event never mutated

    expect(record.semantic_name).toBe('tool.completed');
    expect(record.payload.duration_ms).toBe(42);
    expect(record.payload.queue_ms).toBe(7);
    expect(record.payload.tool_name).toBe('Edit');
    expect(record.payload.operation).toBe('PostToolUse');
    expect(record.payload.name).toBe('post-tool-use/record-execution');
    expect(record.payload.outcome).toBe('ok');
    // No host usage on hook rows → explicitly unknown, never 0.
    expect(record.payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
    // Non-allowlisted owner fields never cross the seam.
    expect(record.payload.toolUseId).toBeUndefined();
    expect(record.payload.tool_use_id).toBeUndefined();

    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: STAGED });
    expect(recorder.emit(record).status).toBe('accepted');
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('ok');
    expect(flush.written).toBe(1);

    const { records, ok } = await collect(root);
    expect(ok).toBe(true);
    expect(records).toHaveLength(1);
    // Stored record is the sanitized form of what emit accepted.
    const clean = sanitizeObserved(record);
    expect(clean.ok).toBe(true);
    expect(records[0]).toEqual({ ...clean.record, monotonic_ns: expect.any(Number) });
    expect(records[0].payload.duration_ms).toBe(42);
  });

  it('case 2: malformed/unallowlisted input → null or explicit UNKNOWN; never throws, never fabricates', () => {
    for (const bad of [null, undefined, 42, 'row', [], { v: 99, ts: 1, hook: 'x' }, { ts: 'nope' }]) {
      expect(() => adaptHookTelemetryEvent(bad)).not.toThrow();
      expect(adaptHookTelemetryEvent(bad)).toBeNull();
    }
    // Nothing identifying the hook → null (unallowlisted input never persisted).
    expect(adaptHookTelemetryEvent({ v: 1, ts: 1 })).toBeNull();

    // Honest unknowns stay unknown: missing elapsedMs and missing host usage.
    const blind = adaptHookTelemetryEvent(hookRow({ elapsedMs: null, stageMs: undefined }));
    expect(blind).not.toBeNull();
    expect(blind.payload.duration_ms).toBeNull();
    expect(blind.payload.queue_ms).toBeUndefined();
    expect(blind.payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
    expect(blind.payload.telemetry_complete).toBe(false);
    expect(JSON.stringify(blind)).not.toMatch(/"value": 0/);
  });

  it('case 3: flush through the seam respects a tight deadline; caller never blocks', async () => {
    const slowWriter = () =>
      new Promise((resolve) => {
        const t = setTimeout(() => resolve({ ok: true }), 10_000);
        if (t.unref) t.unref();
      });
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: STAGED, writer: slowWriter });
    const ctx = createAdapterContext({ writerId: 'adapter-hook-test' });

    for (let i = 0; i < 3; i += 1) {
      const record = adaptHookTelemetryEvent(hookRow({ ts: Date.UTC(2026, 0, 1, 0, 0, i) }), ctx);
      expect(record).not.toBeNull();
      expect(recorder.emit(record).status).toBe('accepted');
    }
    const t0 = Date.now();
    const flush = await recorder.flush({ deadlineMs: 50 });
    const elapsed = Date.now() - t0;
    expect(['partial', 'ok']).toContain(flush.status);
    expect(elapsed).toBeLessThan(5000);
    if (flush.status === 'partial') expect(flush.reason).toBe('deadline');
  });

  it('case 5: health counters visible through the seam under forced overflow', async () => {
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: STAGED, queueSize: 2, writer: async () => ({ ok: true }) });
    const ctx = createAdapterContext({ writerId: 'adapter-hook-test' });

    let accepted = 0;
    let dropped = 0;
    for (let i = 0; i < 5; i += 1) {
      const record = adaptHookTelemetryEvent(hookRow({ ts: Date.UTC(2026, 0, 1, 0, 0, i) }), ctx);
      const r = recorder.emit(record);
      if (r.status === 'accepted') accepted += 1;
      else dropped += 1;
    }
    const health = recorder.health();
    expect(health.accepted).toBe(accepted + dropped); // every emitted record entered the bound
    expect(health.dropped_oldest).toBe(3); // queue bound 2 → three evictions
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).toBe('ok');
    const after = recorder.health();
    expect(after.written).toBe(2);
    expect(after.dropped_oldest).toBe(3);
    expect(after.queue_depth).toBe(0);
  });

  it('case 4: paired bench prints p50/p95/p99 emit+flush, bytes/record, heap delta; exits 0', () => {
    const run = spawnSync(process.execPath, [benchPath, '--json', '--reps', '20'], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    const report = JSON.parse(run.stdout);
    for (const key of ['p50', 'p95', 'p99']) {
      expect(report.emit[key]).toEqual(expect.any(Number));
      expect(report.flush[key]).toEqual(expect.any(Number));
      expect(report.baseline[key]).toEqual(expect.any(Number));
    }
    expect(report.bytesPerRecord).toEqual(expect.any(Number));
    expect(report.heapDeltaBytes).toEqual(expect.any(Number));
    expect(report.reps).toBe(20);
    expect(report.instrumented.events).toBeGreaterThan(0);
    expect(report.instrumented.recordsWritten).toBeGreaterThan(0);
  });
});
