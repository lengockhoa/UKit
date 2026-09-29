# ADR — Analytics storage: stream aggregates over retained segments, no new DB

- Status: accepted (C54, TASK-008)
- Date: 2026-09-24
- Spec: SPEC §14 (chosen default), §5 DF-FR05/DF-FR09, §8

## Context

The deterministic analyzer (`src/core/observability/analytics/`) needs a
queryable form of the retained telemetry: per-trace summaries, percentiles,
causal critical path, retry/drop/cache metrics, cohort denominators. Two
storage strategies were on the table for the derived index.

## Options

1. **Stream aggregates over retained JSONL segments** — `rebuildIndex(root)`
   reads the append-only segment store via `readSegments`, groups by
   `trace_id`, and re-derives every summary in memory. No new persistence
   layer; the segments remain the single source of truth.
2. **SQLite (or any embedded DB) as a derived index** — persist summaries in
   a queryable store, incrementally maintained.

## Decision

**Option 1 — stream aggregates, no new DB.** Rationale:

- The segment store is already the canonical retained-fact layer; a second
  store creates a consistency problem (index vs. facts) that must itself be
  verified, versioned, and recovered.
- Rebuild is recovery, not mutation (SPEC §13): derived state can always be
  recomputed from retained facts, so persisting it buys nothing until read
  volume is measured.
- Corpus-scale rebuild is already fast (~1ms for the seeded 24-record
  corpus; see `scripts/bench/data-foundation.mjs --analytics`).
- No new dependency, no new file format, no migration surface — consistent
  with the cycle's "never a new DB" storage rule (SPEC §6).

## Reversal trigger

Revisit only when a **measured** benchmark shows stream rebuild is the
bottleneck — e.g. `rebuildIndex` latency or memory exceeding an agreed bound
on a realistic retained-segment volume (order: full 50MB soft-cap store).
The trigger is a number from `scripts/bench/data-foundation.mjs`, not a
guess. If reversed, the SQLite index is still a *derived* cache: segments
stay canonical and the index must be rebuildable from them at any time.
