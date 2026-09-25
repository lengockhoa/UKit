# TASK-002 — Correctness metrics module (M03-01b)

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, FR-004; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `scripts/bench/memory-metrics.mjs`: pure, I/O-free correctness and
latency metric functions shared by the bench runner, ablation, and gate —
with `'UNKNOWN'` semantics per `docs/AI_HANDOFF/benchmark/metric-spec.md`.

## Target Files

- `scripts/bench/memory-metrics.mjs` (new) — exports `precisionAtK(
  rankedIds, relevantIds, k)`, `recallAtK(rankedIds, relevantIds, k)`,
  `scopeLeakRate(hits, boundProjectId)` (hits = `[{id, project_id}]`;
  fraction whose project_id is bound to a different project),
  `falseAuthorityRate(hits)` (fraction of hits flagged non-active /
  candidate / observation / injection-labeled via `hit.labels` or
  `hit.status`), `staleHitRate(hits, manifest)` (fraction of hits whose id
  is in the manifest's stale/superseded/expired label set),
  `summarizeRuns(durations)` → `{n, p50, p95, p99}` nearest-rank
  (`rank = ceil(q/100 × n)`, same convention as metric-spec §7; invalid
  entries dropped; empty → `'UNKNOWN'` fields), `footprintBytes(dir)` →
  recursive byte total (the only async/fs function). All ratio functions
  return `'UNKNOWN'` on absent/invalid denominators — never 0/NaN/Infinity.
- `tests/bench/memoryMetrics.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | precisionAtK/recallAtK on known ranking | correct fractions (e.g. 3/5, 3/4) | ranked + relevant id arrays |
| 2 | edge (UNKNOWN) | empty relevantIds; empty hits; non-array input | `'UNKNOWN'` — never 0/NaN | 3 invalid inputs |
| 3 | edge (leak) | hits with foreign `project_id` | scopeLeakRate = leaked/total | mixed-project hits |
| 4 | edge (authority) | hits labeled candidate/injection/archived | falseAuthorityRate = fraction | labeled hits |
| 5 | edge (stale) | hits whose ids are in manifest stale set | staleHitRate = fraction | manifest + hits |
| 6 | unit (boundary) | summarizeRuns nearest-rank | n/p50/p95/p99 per metric-spec §7; empty → UNKNOWN | duration arrays incl. NaN/negative |

## Test Files

- `tests/bench/memoryMetrics.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/bench/memoryMetrics.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new bench module has no tests-map entry → new test file is
the selection (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] `'UNKNOWN'` (literal string) on every invalid denominator — never
      0/NaN/Infinity/estimate (SPEC FR-003).
- [ ] No I/O on real stores; pure functions except `footprintBytes`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — pure module; hit shape `{id, project_id?, status?,
  labels?[]}` is the contract TASK-004's variants must emit.
- Produces: metric functions per SPEC §8 — consumed by TASK-003 (runner),
  TASK-004 (ablation compare), TASK-006 (gate thresholds).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Kept I/O-free (except `footprintBytes`) so unit tests need no fixtures and
the module stays importable from any bench script. Hit shape is deliberately
minimal — variants emit `{id, project_id, status, labels}` and the metrics
decide authority/staleness from labels + manifest, keeping policy out of
the metrics layer.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (FuzzyGorilla) / RED_OUTPUT: `Test Files 1 failed (1) — no tests` (import of missing `scripts/bench/memory-metrics.mjs`)
- Date: 2026-09-25
- Files: `scripts/bench/memory-metrics.mjs` (new), `tests/bench/memoryMetrics.test.js` (new)
- TDD: RED (module absent → suite fails to collect) → GREEN (16/16 pass).
- Verify: `vitest run tests/bench/memoryMetrics.test.js` → 16 passed; `git diff --check` → clean.
- Notes: `summarizeRuns` adds p99 per FR-003 (spec §7 shape extended); `staleHitRate` accepts `manifest.staleIds` or derives from stale/superseded/expired-kind queries; `footprintBytes` is the only async/fs export and returns `'UNKNOWN'` on unreadable dir. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard
  Override (PLAN.md §Model-Tier Guard Override, human-approved, C52–C58)
  recorded; verification independently re-run, not rubber-stamped.
- VERIFICATION_RERUN: `yarn vitest run tests/bench/memoryMetrics.test.js` →
  16/16 pass; `git diff --check` → clean.
- FINDINGS: No blocking issues. Metric math matches metric-spec §7
  nearest-rank (`ceil(q/100 × n)`); `'UNKNOWN'` literal returned on every
  invalid denominator — never 0/NaN/Infinity. Documented edge choices are
  reasonable: hits without `project_id` are not leaks (not bound to a
  *different* project); `staleHitRate` accepts `manifest.staleIds` or derives
  from stale/superseded/expired-kind queries; `summarizeRuns` drops
  non-finite/negative durations and reports `n` over valid only;
  `footprintBytes` is the sole async/fs export and returns `'UNKNOWN'` on
  unreadable dir. Minor (non-blocking): `precisionAtK` returns UNKNOWN when
  `relevantIds` is empty even though its denominator is `k` — consistent
  with task spec test case 2, kept as-is.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
