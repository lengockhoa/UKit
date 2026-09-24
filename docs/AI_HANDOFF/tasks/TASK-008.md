# TASK-008 — Deterministic analytics: summary, rebuild, digest

- Status: `approved_minor`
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

- 2026-09-24T17:50:30+07:00 · milestone: analytics-green · last-green: 10/10 new tests + 156/156 observability suite + `--analytics` exit 0 · files: src/core/observability/analytics/summary.js, src/core/observability/analytics/rebuild.js, src/core/observability/analytics/digest.js, tests/core/observability/analytics.test.js, tests/core/observability/digest.test.js, scripts/bench/data-foundation.mjs, docs/AI_HANDOFF/inventory/adr-storage-analytics.md, tests/core/observability/baseline.test.js, tests/core/observability/recorder.test.js · drift: baseline.test.js + recorder.test.js updated — they pinned the exit-2 stub contract this task replaces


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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec008-2
SUMMARY: Implemented the deterministic analyzer (summarizeTrace/rebuildIndex/renderTraceDigest) under src/core/observability/analytics/, the stream-vs-SQLite storage ADR, and the --analytics bench subcommand replacing the exit-2 stub.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (deterministic rebuild, causal critical path, missing/sampled flags, truncated tail + mixed versions, bounded deterministic digest)
FILES_CHANGED:
  - src/core/observability/analytics/summary.js: summarizeTrace — span pairing, causal critical path (max branch + wall-clock extent, never additive), min-sample percentiles (p50 n≥2, p95 n≥20, p99 n≥100 → null below), retry/drop/cache/resource metrics, telemetry_complete flag, coverage denominators, metric_version df-m1
  - src/core/observability/analytics/rebuild.js: rebuildIndex — streams readSegments, groups by trace_id, sorted summaries + coverage (records_read, untraced, traces + reader gap counters), ok flag
  - src/core/observability/analytics/digest.js: renderTraceDigest — markdown sections in evaluator reading order (summary→anomalies→digest→evidence), 8KB hard cap with explicit truncation marker, unknown rendered as `unknown` never 0, drill-down record refs
  - scripts/bench/data-foundation.mjs: --analytics subcommand — corpus → recorder → temp store → rebuildIndex; prints summaries+coverage, asserts equivalence to direct summarizeTrace; exit 0/1
  - docs/AI_HANDOFF/inventory/adr-storage-analytics.md: stream-aggregates decision, SQLite rejected until measured, reversal trigger = measured rebuild bottleneck
  - tests/core/observability/analytics.test.js: 6 tests (new)
  - tests/core/observability/digest.test.js: 4 tests (new)
  - tests/core/observability/baseline.test.js: stub-exit-2 test replaced with --analytics contract test (stub contract superseded by this task)
  - tests/core/observability/recorder.test.js: same — --analytics assertion updated to exit 0 + equivalence
TESTS_ADDED:
  - tests/core/observability/analytics.test.js: critical path causal/sequential/parent-dominates, missing/sampled flags + null percentiles + unknown resource, cache+retries, deterministic byte-identical rebuild, truncated tail + mixed schema + quarantine coverage
  - tests/core/observability/digest.test.js: 8KB cap + byte-stable on 500-span trace, section order, drill-down refs + explicit unknowns, incomplete telemetry marked
RED_OUTPUT: |
  FAIL tests/core/observability/analytics.test.js
  FAIL tests/core/observability/digest.test.js
  Error: Failed to load url ../../../src/core/observability/analytics/summary.js ... Does the file exist?
  Test Files 2 failed (2) — module did not exist (RED confirmed)
VERIFICATION:
  command: yarn vitest run tests/core/observability/analytics.test.js tests/core/observability/digest.test.js
  result: 10 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/digest.test.js (4 tests) 12ms
    ✓ tests/core/observability/analytics.test.js (6 tests) 26ms
    Test Files  2 passed (2)
    Tests  10 passed (10)
  command: node scripts/bench/data-foundation.mjs --analytics
  result: exit 0
  output_excerpt: |
    "bench": "analytics", "records": 24, "flush_status": "ok",
    "equivalent_to_direct": true, coverage.traces=5, corrupt_lines=0
  command: ./node_modules/.bin/vitest run tests/core/observability/ (regression sweep)
  result: 156 pass / 0 fail / exit 0 — all 7 observability suites green
ISSUES: none — note: node_modules symlinked into worktree for vitest resolution (untracked, removed before commit)
HANDOFF_TO_REVIEWER: yes — handoff.reviewer gate per run config
NEXT: ready for review
```

## Reviewer Verdict

```
VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (executor model unverified — human confirm; single-model host, PLAN.md Model-Tier Guard Override applies)
VERIFICATION_RERUN:
  - yarn vitest run tests/core/observability/analytics.test.js tests/core/observability/digest.test.js → 10/10 PASS, exit 0
  - node scripts/bench/data-foundation.mjs --analytics → exit 0, equivalent_to_direct=true, traces=5, corrupt_lines=0
FINDINGS:
  critical: none
  important: none
  minor:
    - digest.js truncation binary-searches UTF-16 code-unit boundary; a surrogate pair at the cut point could emit a lone surrogate (renders as U+FFFD). Cosmetic only.
    - summarizeTrace counts records lacking trace_id in coverage.records but not in records_with_trace; the gap is visible in coverage but does not flip telemetry_complete. Acceptable — rebuildIndex pre-filters untraced records.
    - criticalPath recursion is cycle-safe only because single-parent spans make cycles unreachable from roots; a defensive visited-set would harden against future multi-parent shapes. Non-blocking.
  notes: causal critical path verified (max branch + wall-clock extent, never additive); min-sample percentiles (p50 n≥2, p95 n≥20, p99 n≥100) return null below threshold; cache.hit_rate null when unobserved; ADR is one page with measured reversal trigger; src/diagnostics/* untouched; baseline/recorder test drift is the sanctioned stub-contract replacement.
NEXT_STATUS_FOR_INDEX: approved_minor
```

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
