# W2 G2-FR03 — Recorder overhead benchmark (measured)

Recorded 2026-09-25 by TASK-001. Real measurement on the executor host — no
fabricated targets.

## Method

- Command: `node scripts/bench/recorder-overhead.mjs --json` (30 reps × 24
  events = 720 samples/arm).
- Workload: hook-telemetry-shaped rows derived deterministically from the
  seeded corpus `tests/fixtures/observability/corpus.json` (seed=42, one event
  per corpus record).
- Baseline arm: status-quo owner append path —
  `fs.appendFileSync(JSON.stringify(row))` per event (what `hook-telemetry.mjs`
  does today, minus shell overhead).
- Instrumented arm: `adaptHookTelemetryEvent(row) → recorder.emit() →
  flush({deadlineMs: 100})` per event into a real temp segment store — the
  seam a hook would run inside its deadline. `emit` timing covers
  adapt+emit only; `flush` covers the queued segment write.
- Host: darwin arm64 (Apple M4), Darwin 24.2.0, Node v22.22.1.
- Revision: `71d4b45a` (worktree `.worktrees/task-001`, uncommitted changes).

## Verbatim output (`--json`)

```json
{
  "bench": "recorder-overhead",
  "host": {
    "platform": "darwin",
    "arch": "arm64",
    "release": "24.2.0",
    "cpu": "Apple M4",
    "node": "v22.22.1"
  },
  "revision": "71d4b45a",
  "measured_at": "2026-09-25T07:41:01.917Z",
  "workload": {
    "corpus": "tests/fixtures/observability/corpus.json",
    "seed": 42,
    "events_per_rep": 24,
    "reps": 30
  },
  "reps": 30,
  "baseline": {
    "n": 720,
    "min": 0.01225,
    "max": 0.089125,
    "mean": 0.0184,
    "stdev": 0.0054,
    "p50": 0.017333,
    "p95": 0.026042,
    "p99": 0.034958
  },
  "emit": {
    "n": 720,
    "min": 0.051333,
    "max": 1.815458,
    "mean": 0.0667,
    "stdev": 0.0676,
    "p50": 0.060458,
    "p95": 0.076375,
    "p99": 0.149459
  },
  "flush": {
    "n": 720,
    "min": 0.230166,
    "max": 1.565625,
    "mean": 0.2865,
    "stdev": 0.0707,
    "p50": 0.2725,
    "p95": 0.341666,
    "p99": 0.508541
  },
  "bytesPerRecord": 593,
  "heapDeltaBytes": 1987560,
  "wall_clock_ms": 279,
  "instrumented": {
    "events": 720,
    "recordsWritten": 720,
    "segmentBytes": 426918,
    "health": {
      "stage": "default",
      "queue_depth": 0,
      "queue_bound": 1024,
      "accepted": 720,
      "written": 720,
      "dropped_stage_off": 0,
      "dropped_invalid": 0,
      "dropped_sanitized": 0,
      "dropped_oldest": 0,
      "dropped_write": 0,
      "write_failures": 0,
      "invalid_spans": 0,
      "last_error": null
    }
  },
  "baselineBytes": 124410
}
```

## Reading

- emit overhead (adapt+emit) p50 0.060 ms, p99 0.149 ms — sub-millisecond per
  hook event, well inside a hook deadline.
- Per-event flush p50 0.273 ms, p99 0.509 ms — includes a real fsync-free
  segment append + integrity write; still sub-millisecond p99 on this host.
- Delta vs the status-quo append (~0.017 ms p50) is ~0.32 ms p50 per event
  end-to-end (emit + flush); absolute overhead, not a target.
- Heap delta ~1.9 MB across 720 emit+flush cycles (~2.7 KB/event amortized;
  includes harness allocations).
- 720/720 events written, zero drops, health counters consistent.
