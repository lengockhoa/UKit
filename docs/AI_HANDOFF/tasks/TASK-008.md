# TASK-008 — Deterministic analytics: summary, rebuild, digest

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W2)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR09, DF-FR02; §8; §12; §14 (stream-aggregate ADR default)
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Implement the deterministic analyzer — trace summaries with percentiles, causal critical path, retry/drop/cache metrics, cohort denominators — plus rebuild-from-retained-facts and the bounded AI-readable digest; record the stream-vs-SQLite storage ADR (decision: stream aggregates, no new DB).

## Target Files

- `src/core/observability/analytics/` (new dir) — `summary.js` (`summarizeTrace(records): TraceSummary`), `rebuild.js` (`rebuildIndex(root): { summaries, coverage }`), `digest.js` (`renderTraceDigest(summary, evidence): string`) — ONE module target
- `docs/AI_HANDOFF/inventory/adr-storage-analytics.md` (new) — storage ADR: stream/JSON chosen, SQLite rejected until measured (SPEC §14 default)
- `tests/core/observability/` (new) — `analytics.test.js` + `digest.test.js`; plus implement `--analytics` subcommand in `scripts/bench/data-foundation.mjs` (replaces exit-2 stub) — ONE test-target group + bench edit

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | rebuild is deterministic | `rebuildIndex` run twice over the same retained segments produces byte-identical summaries; each carries `metric_version` + cohort/coverage counts | recorder-written temp store |
| 2 | unit | critical path is causal, not additive | trace with parallel spans 80ms + 420ms under one parent → `critical_path_ms === 420` (max causal branch), never 500 | synthetic records |
| 3 | edge | missing/sampled data flagged | trace with dropped events or `resource.source: 'UNKNOWN'` → summary flags `telemetry_complete: false`, loss counters visible; percentile functions return `null` (not fabricated numbers) when sample < minimum; no provider-token value ever invented | corpus + synthetic |
| 4 | edge | truncated tail + mixed versions | segment ending mid-record (pre-recovery) or mixed `schema_version` 1-only store: rebuild skips/quarantines cleanly, reports coverage gaps; unknown future version rejected explicitly | file surgery |
| 5 | unit | digest is bounded and deterministic | `renderTraceDigest` output ≤ 8KB for largest corpus trace, stable across runs, contains drill-down refs (segment/record IDs) and explicit unknowns; AI-reading sequence summary→anomalies→digest→evidence reflected in section order | corpus |

## Test Files

- `tests/core/observability/analytics.test.js` (new), `tests/core/observability/digest.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/analytics.test.js tests/core/observability/digest.test.js
node scripts/bench/data-foundation.mjs --analytics
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `summarizeTrace`, `rebuildIndex`, `renderTraceDigest` exist with SPEC §8 signatures.
- [ ] Percentiles p50/p95/p99 computed from causal spans; parallel durations never summed.
- [ ] ADR written with the stream-first decision + reversal trigger (measured benchmark win later).
- [ ] Existing `src/diagnostics/*` owners untouched.
- [ ] Tests PASS after RED.

## Dependencies

- TASK-006 (`readSegments`), TASK-007 (recorder used in test setup + `--analytics` stub contract)

## Interfaces

- Consumes: `readSegments(root, opts)` (TASK-006); corpus + recorder-created temp stores (TASK-002/007)
- Produces: `summarizeTrace(records): TraceSummary`, `rebuildIndex(root): { summaries, coverage }` (TASK-011 opportunities, TASK-012 evaluation, TASK-014 rollout checks); `renderTraceDigest(summary, evidence): string` (TASK-009 support view, TASK-014 AI packet input); `TraceSummary` shape = `{ trace_id, spans[], durations{}, critical_path_ms, retries, drops, cache{}, resource{}, telemetry_complete, coverage{}, metric_version }`.

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: ADR is a decision record, not an essay — one page: context/options/decision/reversal trigger. Cache-miss metrics only when a cache record exists; absence = UNKNOWN, never `hit_rate: 0`.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
