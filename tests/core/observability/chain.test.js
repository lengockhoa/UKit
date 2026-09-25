import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import {
  resolveSeamStages,
  resolveSeamConfig,
} from '../../../src/core/observability/rollout.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { readSegments } from '../../../src/core/observability/segments/readSegments.js';
import { rebuildIndex } from '../../../src/core/observability/analytics/rebuild.js';
import { renderStoreDigest } from '../../../src/core/observability/analytics/storeDigest.js';
import { cohortize } from '../../../src/core/observability/analytics/cohorts.js';
import { adaptDecisionReceipts } from '../../../src/core/observability/adapters/decisionAdapter.js';
import { adaptContextItems } from '../../../src/core/observability/adapters/contextAdapter.js';
import { adaptHookTelemetryEvent } from '../../../src/core/observability/adapters/hookTelemetryAdapter.js';

const tmpRoots = [];

function tmp(prefix = 'ukit-chain-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

// Deterministic monotonic clock: t0 + index ns.
function fakeClock(start = 1_000_000_000) {
  let tick = 0;
  let iso = 0;
  return {
    nowNs: () => start + tick++ * 1_000_000,
    nowMs: () => (start + tick * 1_000_000) / 1e6,
    iso: () => new Date(Date.parse('2026-01-01T00:00:00Z') + iso++ * 1000).toISOString(),
  };
}

async function collect(root) {
  const records = [];
  const it = readSegments(root);
  for await (const r of it) records.push(r);
  return { records, coverage: it.coverage, ok: it.ok };
}

function fileHashes(dir) {
  const hashes = new Map();
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) {
        hashes.set(
          path.relative(dir, p),
          crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),
        );
      }
    }
  };
  walk(dir);
  return hashes;
}

describe('chain — adapter → emit → segments → rebuild → storeDigest', () => {
  it('provenance survives the full chain: receipt≠applied, context usage, UNKNOWN token, causal latency', async () => {
    const config = { observability: { stage: 'shadow' } };
    // Analytics is bound to the shadow rung: where the recorder writes,
    // the derived lane is effective.
    expect(resolveSeamStages(config).analytics).toBe('shadow');
    const root = path.join(tmp(), 'segments');
    const clock = fakeClock();
    const recorder = createRecorder({ root, config, clock });

    // --- decision receipts: selected ≠ applied ---
    const receipts = [
      { experiment: 'route', stage: 'shadow', checkpoint: 'pre', outcomeClass: 'ok', ts: '2026-01-01T00:00:01Z' },
      { experiment: 'route', stage: 'shadow', checkpoint: 'post', status: 'applied', ts: '2026-01-01T00:00:02Z' },
    ];
    const decisionRecords = adaptDecisionReceipts(receipts, {
      bootId: 'boot-chain', clock: () => '2026-01-01T00:00:03Z',
    });
    expect(decisionRecords).toHaveLength(2);
    for (const record of decisionRecords) {
      record.trace_id = 'trace-chain';
      expect(recorder.emit(record).status).toBe('accepted');
    }

    // --- context items: injected-but-unreferenced is a signal, not a verdict ---
    const ctxRecords = adaptContextItems([
      { kind: 'rule', ref: 'r-1', injected: true, referenced: true, ts: '2026-01-01T00:00:04Z' },
      { kind: 'file', ref: 'f-9', selected: true, injected: true, referenced: false, ts: '2026-01-01T00:00:05Z' },
    ], { bootId: 'boot-chain', clock: () => '2026-01-01T00:00:06Z' });
    expect(ctxRecords).toHaveLength(2);
    for (const record of ctxRecords) {
      record.trace_id = 'trace-chain';
      expect(recorder.emit(record).status).toBe('accepted');
    }

    // --- hook telemetry: no host usage → resource stays UNKNOWN ---
    const hookRecord = adaptHookTelemetryEvent(
      { v: 1, hook: 'hook-a', hookEvent: 'PostToolUse', toolName: 'Edit', elapsedMs: 7, outcome: 'ok' },
      { boot_id: 'boot-chain', writer_id: 'adapter-hook-telemetry', sequence: 0, now: () => '2026-01-01T00:00:07Z' },
    );
    expect(hookRecord).not.toBeNull();
    hookRecord.trace_id = 'trace-chain';
    expect(recorder.emit(hookRecord).status).toBe('accepted');

    // --- causal latency: root execution with two PARALLEL tool children ---
    const execStartNs = clock.nowNs();
    const span = {
      trace_id: 'trace-chain',
      span_id: 'span-root',
      execution_id: 'exec-chain',
      operation: 'task',
      start_ns: execStartNs,
      ended: false,
    };
    recorder.emit({
      semantic_name: 'execution.started',
      trace_id: 'trace-chain',
      span_id: 'span-root',
      parent_span_id: null,
      execution_id: 'exec-chain',
      monotonic_ns: execStartNs,
      wall_time_utc: '2026-01-01T00:00:08Z',
      payload: { operation: 'task' },
    });
    // Two parallel children, 40ms and 20ms measured — path takes the max
    // branch (40), never the sum (60).
    for (const [spanId, startNs, durMs] of [
      ['span-tool-a', execStartNs + 5_000_000, 40],
      ['span-tool-b', execStartNs + 10_000_000, 20],
    ]) {
      recorder.emit({
        semantic_name: 'tool.started',
        trace_id: 'trace-chain',
        span_id: spanId,
        parent_span_id: 'span-root',
        monotonic_ns: startNs,
        wall_time_utc: '2026-01-01T00:00:09Z',
        payload: { operation: 'tool', tool: spanId },
      });
      recorder.emit({
        semantic_name: 'tool.completed',
        trace_id: 'trace-chain',
        span_id: spanId,
        parent_span_id: 'span-root',
        monotonic_ns: startNs + durMs * 1e6,
        wall_time_utc: '2026-01-01T00:00:10Z',
        payload: { operation: 'tool', tool: spanId, duration_ms: durMs },
      });
    }
    // Root ends without its own duration — the path comes from children.
    recorder.endSpan({ ...span }, 'completed');

    const flush = await recorder.flush({ deadlineMs: 10_000 });
    expect(flush.status).toBe('ok');
    expect(flush.written).toBeGreaterThan(0);

    // --- read back: provenance intact on disk ---
    const { records } = await collect(root);
    const decisions = records.filter((r) => r.semantic_name === 'decision.made');
    expect(decisions).toHaveLength(2);
    const unapplied = decisions.filter((r) => r.payload.applied === false);
    const applied = decisions.filter((r) => r.payload.applied === true);
    expect(unapplied).toHaveLength(1);
    expect(applied).toHaveLength(1);
    expect(unapplied[0].payload.selected).toBe(true); // selected ≠ applied
    expect(unapplied[0].record_type).toBe('decision');

    const items = records.filter((r) => r.semantic_name === 'context.item.injected');
    expect(items).toHaveLength(2);
    const unused = items.find((r) => r.payload.usage_signal === 'potentially_unused');
    expect(unused).toBeDefined();
    expect(unused.payload.item_ref).toBe('f-9');
    expect(unused.payload.evaluator_caveat).toBeTruthy();

    const hook = records.find((r) => r.writer_id === 'adapter-hook-telemetry');
    expect(hook).toBeDefined();
    expect(hook.payload.resource).toEqual({ value: null, source: 'UNKNOWN' });

    // --- rebuild → cohorts → store digest ---
    const rebuilt = await rebuildIndex(root);
    expect(rebuilt.ok).toBe(true);
    expect(rebuilt.coverage.records_read).toBe(records.length);
    const summary = rebuilt.summaries.find((s) => s.trace_id === 'trace-chain');
    expect(summary).toBeDefined();

    // Causal path: max single branch (40ms), not the sum (60ms).
    expect(summary.critical_path_ms).toBe(40);
    expect(summary.spans.map((s) => s.span_id).sort()).toEqual(
      ['span-root', 'span-tool-a', 'span-tool-b'].sort(),
    );

    // UNKNOWN token usage lands in an UNKNOWN-source cohort with its own
    // denominator — never coerced to 0.
    expect(summary.resource.unknown_count).toBeGreaterThan(0);
    const cohorts = [...cohortize(rebuilt.summaries).values()];
    const unknownCohort = cohorts.find((c) => c.token_source === 'UNKNOWN');
    expect(unknownCohort).toBeDefined();
    expect(unknownCohort.denominators.traces).toBeGreaterThan(0);
    expect(unknownCohort.aggregates.resource_unknown).toBeGreaterThan(0);

    const digest = renderStoreDigest(rebuilt);
    expect(digest).toContain('trace-chain');
    expect(digest).toContain('resource_total=unknown');
    expect(digest).toContain('critical_path_ms=40');
    // UNKNOWN cohort row renders UNKNOWN, never 0.
    expect(digest).toMatch(/\| execution \| df-m1 \| UNKNOWN \|/);
  });

  it('analytics seam stays gated below shadow even while recorder runs', async () => {
    // A restrictive analytics override turns the derived lane off while the
    // recorder seam keeps writing — binding is per-seam, not piggybacked.
    const config = {
      observability: { stage: 'canary', seams: { analytics: { stage: 'off' } } },
    };
    const stages = resolveSeamStages(config);
    expect(stages.recorder).toBe('canary');
    expect(stages.analytics).toBe('off');
    const view = resolveSeamConfig(config, 'analytics');
    expect(view.observability.stage).toBe('off');
  });
});

describe('chain — rollback: derived output droppable, facts byte-untouched', () => {
  it('digest render + drop leaves segment-root file hashes byte-identical', async () => {
    const config = { observability: { stage: 'shadow' } };
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config, clock: fakeClock() });
    recorder.emit({
      semantic_name: 'execution.started',
      trace_id: 'trace-rb',
      span_id: 'span-rb',
      wall_time_utc: '2026-01-01T00:00:00Z',
      payload: { operation: 'task' },
    });
    await recorder.flush({ deadlineMs: 10_000 });

    const before = fileHashes(root);
    expect(before.size).toBeGreaterThan(0);

    // Full analytics pass: rebuild + digest + cohorts — all derived.
    const rebuilt = await rebuildIndex(root);
    const digest = renderStoreDigest(rebuilt);
    expect(digest).toContain('trace-rb');
    const derivedDir = path.join(tmp(), 'derived');
    fs.mkdirSync(derivedDir, { recursive: true });
    fs.writeFileSync(path.join(derivedDir, 'digest.md'), digest);

    // Rollback = delete derived output only.
    fs.rmSync(derivedDir, { recursive: true, force: true });
    expect(fs.existsSync(derivedDir)).toBe(false);

    // Segment root: same files, byte-identical content.
    const after = fileHashes(root);
    expect(after.size).toBe(before.size);
    for (const [rel, hash] of before) {
      expect(after.get(rel)).toBe(hash);
    }

    // Rebuild remains reproducible after rollback — facts were never touched.
    const rebuilt2 = await rebuildIndex(root);
    expect(rebuilt2.coverage.records_read).toBe(rebuilt.coverage.records_read);
    expect(renderStoreDigest(rebuilt2)).toContain('trace-rb');
  });
});

describe('chain — writer failure mid-chain', () => {
  it('failing writer → typed degradation, chain never throws, digest still renders with gaps', async () => {
    const config = { observability: { stage: 'shadow' } };
    const root = path.join(tmp(), 'segments');
    const writer = async () => ({ ok: false, reason: 'disk-full' });
    const recorder = createRecorder({ root, config, writer, clock: fakeClock() });

    recorder.emit({
      semantic_name: 'execution.started',
      trace_id: 'trace-fail',
      span_id: 'span-f',
      wall_time_utc: '2026-01-01T00:00:00Z',
      payload: { operation: 'task' },
    });
    const flush = await recorder.flush({ deadlineMs: 10_000 });
    expect(flush.status).toBe('error');
    expect(flush.reason).toBe('disk-full');
    expect(flush.dropped).toBe(1);
    expect(recorder.health().write_failures).toBe(1);

    // Nothing landed — rebuild over the empty/degraded store still resolves.
    const rebuilt = await rebuildIndex(root);
    expect(rebuilt.coverage.records_read).toBe(0);
    const digest = renderStoreDigest(rebuilt);
    expect(digest).toContain('records_read: 0');
    expect(digest).toContain('## coverage gaps');
  });
});
