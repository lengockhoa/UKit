#!/usr/bin/env node
// recorder-overhead.mjs (TASK-001, SPEC §2 G2-FR03) — paired baseline vs
// instrumented overhead measurement for the observer seam. REAL measurement
// on this host; no fabricated targets.
//
// Workload: hook-telemetry-shaped events derived deterministically from the
// seeded corpus (tests/fixtures/observability/corpus.json, seed=42) — one
// event per corpus record, timings taken from the record's own duration so
// the fixture stays the single source of truth.
//
//   baseline arm:     appendFileSync(JSON.stringify(row)) to a jsonl file —
//                     the status-quo owner write path (hook-telemetry append).
//   instrumented arm: adaptHookTelemetryEvent(row) → recorder.emit() → flush()
//                     per event into a real temp segment store — the seam a
//                     hook would run inside its deadline.
//
// Both arms repeat the same event corpus --reps times, interleaved per rep
// (baseline pass, then instrumented pass) so drift hits both arms equally.
//
//   node scripts/bench/recorder-overhead.mjs [--json] [--reps N]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { adaptHookTelemetryEvent } from '../../src/core/observability/adapters/hookTelemetryAdapter.js';
import { createAdapterContext } from '../../src/core/observability/adapters/common.js';
import { createRecorder } from '../../src/core/observability/emit/recorder.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');

const args = process.argv.slice(2);
const json = args.includes('--json');
const repsFlag = args.indexOf('--reps');
const REPS = repsFlag !== -1 ? Number.parseInt(args[repsFlag + 1], 10) : 30;
if (!Number.isInteger(REPS) || REPS <= 0) {
  console.error('--reps must be a positive integer');
  process.exit(2);
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = n ? sorted.reduce((s, v) => s + v, 0) / n : 0;
  const variance = n ? sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / n : 0;
  return {
    n,
    min: n ? sorted[0] : null,
    max: n ? sorted[n - 1] : null,
    mean: Number(mean.toFixed(4)),
    stdev: Number(Math.sqrt(variance).toFixed(4)),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
  };
}

function dirBytes(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirBytes(p);
    else total += fs.statSync(p).size;
  }
  return total;
}

function gitRevision() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: repoRoot, encoding: 'utf8', timeout: 10_000 }).trim();
  } catch {
    return 'unknown';
  }
}

// --- workload: corpus records → hook-telemetry-shaped rows ------------------
let corpus;
let sourceRecords;
try {
  corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  sourceRecords = corpus.traces.flatMap((t) => t.records);
} catch {
  console.error(
    `recorder-overhead: cannot load ${corpusPath} — run 'node scripts/bench/data-foundation.mjs --fixture' first`,
  );
  process.exit(1);
}
const events = sourceRecords.map((r, i) => ({
  v: 1,
  ts: Date.parse(r.wall_time_utc),
  hookEvent: 'PostToolUse',
  toolName: typeof r.payload?.tool_name === 'string' ? r.payload.tool_name : 'BenchTool',
  toolUseId: `bench-${r.record_id ?? i}`,
  hook: 'post-tool-use/bench-hook',
  elapsedMs: Number.isFinite(r.payload?.duration_ms) ? r.payload.duration_ms : (i % 53),
  outcome: 'ok',
  ...(i % 3 === 0 ? { stageMs: i % 7 } : {}),
}));

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bench-'));
const baselineFile = path.join(tmpRoot, 'baseline.jsonl');
const segmentRoot = path.join(tmpRoot, 'segments');

const baselineMs = [];
const emitMs = [];
const flushMs = [];

const heapBefore = process.memoryUsage().heapUsed;
let recordsWritten = 0;
let recordsEmitted = 0;
let lastHealth = null;
const wallStart = Date.now();

const recorder = createRecorder({
  root: segmentRoot,
  config: { observability: { stage: 'default' } },
});

try {
  for (let rep = 0; rep < REPS; rep += 1) {
    // baseline arm — status-quo owner append path
    for (const event of events) {
      const line = JSON.stringify(event) + '\n';
      const t0 = process.hrtime.bigint();
      fs.appendFileSync(baselineFile, line);
      baselineMs.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    // instrumented arm — adapt → emit → flush per event (hook-deadline seam)
    const ctx = createAdapterContext({ writerId: 'adapter-hook-bench' });
    for (const event of events) {
      const t0 = process.hrtime.bigint();
      const record = adaptHookTelemetryEvent(event, ctx);
      if (record) recorder.emit(record);
      emitMs.push(Number(process.hrtime.bigint() - t0) / 1e6);

      const f0 = process.hrtime.bigint();
      await recorder.flush({ deadlineMs: 100 });
      flushMs.push(Number(process.hrtime.bigint() - f0) / 1e6);
    }
    const h = recorder.health();
    lastHealth = h;
    recordsEmitted += events.length;
  }
} finally {
  const heapAfter = process.memoryUsage().heapUsed;
  const segmentBytes = dirBytes(segmentRoot);
  recordsWritten = lastHealth ? lastHealth.written : 0;

  const report = {
    bench: 'recorder-overhead',
    host: {
      platform: os.platform(),
      arch: os.arch(),
      release: os.release(),
      cpu: os.cpus()?.[0]?.model ?? 'unknown',
      node: process.version,
    },
    revision: gitRevision(),
    measured_at: new Date().toISOString(),
    workload: {
      corpus: path.relative(repoRoot, corpusPath),
      seed: corpus.seed,
      events_per_rep: events.length,
      reps: REPS,
    },
    reps: REPS,
    baseline: stats(baselineMs),
    emit: stats(emitMs),
    flush: stats(flushMs),
    bytesPerRecord: recordsWritten > 0 ? Math.round(segmentBytes / recordsWritten) : null,
    heapDeltaBytes: heapAfter - heapBefore,
    wall_clock_ms: Date.now() - wallStart,
    instrumented: {
      events: recordsEmitted,
      recordsWritten,
      segmentBytes,
      health: lastHealth,
    },
    baselineBytes: fs.existsSync(baselineFile) ? fs.statSync(baselineFile).size : 0,
  };

  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    const f = (v) => (v === null ? 'null' : v.toFixed(3));
    console.log(`reps=${report.reps} events/rep=${events.length} node=${report.host.node} rev=${report.revision}`);
    console.log(`baseline append ms  p50=${f(report.baseline.p50)} p95=${f(report.baseline.p95)} p99=${f(report.baseline.p99)}`);
    console.log(`instrumented emit ms p50=${f(report.emit.p50)} p95=${f(report.emit.p95)} p99=${f(report.emit.p99)} stdev=${report.emit.stdev}`);
    console.log(`instrumented flush ms p50=${f(report.flush.p50)} p95=${f(report.flush.p95)} p99=${f(report.flush.p99)}`);
    console.log(`bytes/record=${report.bytesPerRecord} heapDelta=${report.heapDeltaBytes}B written=${recordsWritten}`);
  }

  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
