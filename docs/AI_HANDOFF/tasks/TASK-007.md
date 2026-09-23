# TASK-007 — Ceremony-delta harness (M05.1' measurement)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008, §11 test matrix
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build the measurement harness that runs `V3_ROUTE_CORPUS` through `deriveTaskRoute` with
Fast Path off vs on and reports the planned-ceremony delta — the evidence gate for the
deferred v3 items. Also locks corpus `expectedRiskFloor`/`expectedFastPathEligible`
assertions now that the fields exist.

## Target Files

- `scripts/bench/v3-ceremony.mjs` — NEW: seed a fixture project (same shape as
  `seedOrchestrationLadderFixtureProject`), run each corpus case through
  `deriveTaskRoute` twice (`routing.fastPath.stage` `off` vs `'shadow'`, with
  `rigor.stage:'shadow'` so `riskFloor` is emitted), collect per-case
  `{ skills, helperCommands, advisoryBlocks, suppressed, elapsedMs }`, print JSON report
  to stdout (`--tsv` for TSV), exit 0 always.
- `tests/index/v3RouteCorpus.test.js` — extend with `expectedRiskFloor` /
  `expectedFastPathEligible` assertions per case (fields produced by TASK-002/003).

## Progress

- 2026-09-23T15:23:00 · milestone: green — harness + corpus assertions · last-green: vitest run tests/benchmarks/v3Ceremony.test.js tests/index/v3RouteCorpus.test.js → 10/10 pass; node scripts/bench/v3-ceremony.mjs exit 0 (28 cases, eligible=3, delta.suppressed=12) · files: scripts/bench/v3-ceremony.mjs, tests/benchmarks/v3Ceremony.test.js, tests/index/v3RouteCorpus.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | harness runs and emits report | spawning `node scripts/bench/v3-ceremony.mjs` exits 0; stdout parses as JSON with `cases[]` + `summary.delta` | corpus + fixture seeding |
| 2 | unit (happy) | delta is measurable | `summary.delta.fastPathEligibleCount > 0` and eligible cases show `suppressed` non-empty in the fastPath-on run | same |
| 3 | unit (happy) | corpus floor/eligibility assertions green | every case's `routeSummary.riskFloor.floor === expectedRiskFloor` and `fastPath.eligible === expectedFastPathEligible` (stages on) | `deriveTaskRoute` per case |
| 4 | edge (CLI surface) | `--tsv` emits TSV | stdout lines are tab-separated with a header row | spawn |
| 5 | edge (degraded input) | unroutable case doesn't crash harness | a case with `targetFile` absent from fixture still produces a row (metrics may be minimal); harness exit 0 | corpus |

## Test Files

- `tests/benchmarks/v3Ceremony.test.js` — NEW; spawns the script via `node` (match
  `tests/benchmarks/docBenchmarkCorpus.test.js` conventions) + holds case 3's corpus
  assertions if they fit better here than in `v3RouteCorpus.test.js` (executor's choice —
  one home per assertion, no duplicates).

## Verification Commands

```bash
yarn vitest run tests/benchmarks/v3Ceremony.test.js tests/index/v3RouteCorpus.test.js
node scripts/bench/v3-ceremony.mjs
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria

- [ ] All 5 test cases PASS.
- [ ] `node scripts/bench/v3-ceremony.mjs` exits 0 and prints the delta report.
- [ ] Corpus `expectedRiskFloor`/`expectedFastPathEligible` assertions green.
- [ ] Harness is measurement-only: no writes outside a temp fixture dir, exit 0 on
  degraded cases.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (`riskFloor` field), TASK-003 (`fastPath` field), TASK-006 (corpus data)

## Interfaces

- Consumes: `V3_ROUTE_CORPUS` (TASK-006); `routeSummary.riskFloor` (TASK-002);
  `routeSummary.fastPath` (TASK-003); `deriveTaskRoute` (existing).
- Produces: `scripts/bench/v3-ceremony.mjs` CLI — JSON report `{cases, summary}` /
  `--tsv`; no module exports required.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Planned-ceremony proxy, not real model tool-call counts — hooks cannot observe model
behavior (SPEC §14). The delta that matters: `suppressed` non-empty + reduced
helper/advisory surface on eligible cases when fastPath is on. If the measured delta is
zero, that IS the finding — report it, don't tune the harness to manufacture one.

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

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:ExecT007-2
- RED_OUTPUT: |
    FAIL tests/benchmarks/v3Ceremony.test.js — all 4 tests: "Cannot find module
    '…/.worktrees/task-007/scripts/bench/v3-ceremony.mjs'" (MODULE_NOT_FOUND).
    tests/index/v3RouteCorpus.test.js: 6/6 pass — the new floor/eligibility test
    locks behavior TASK-002/003 already shipped (expected; assertions are locks).

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT007-2
SUMMARY: Built scripts/bench/v3-ceremony.mjs — seeds the ladder-shaped fixture,
  runs all 28 V3_ROUTE_CORPUS cases through deriveTaskRoute with fastPath stage
  off vs shadow (rigor shadow in both so riskFloor emits), and prints a JSON
  (--tsv for tab-separated) per-case + summary delta report; always exits 0.
  Extended v3RouteCorpus.test.js with staged riskFloor/fastPath assertions.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 covered (case 3 lives in
  tests/index/v3RouteCorpus.test.js per the executor's-choice note; cases 1,2,4,5
  in tests/benchmarks/v3Ceremony.test.js)
FILES_CHANGED:
  - scripts/bench/v3-ceremony.mjs: NEW — measurement harness, JSON/TSV report
  - tests/benchmarks/v3Ceremony.test.js: NEW — 4 spawn-based tests
  - tests/index/v3RouteCorpus.test.js: +1 test locking expectedRiskFloor /
    expectedFastPathEligible against staged deriveTaskRoute
TESTS_ADDED:
  - tests/benchmarks/v3Ceremony.test.js: runs and emits a JSON report with
    cases[] and summary.delta; measures a non-zero Fast Path delta on eligible
    cases; --tsv emits a tab-separated table with a header row; keeps unroutable
    cases as rows and still exits 0
  - tests/index/v3RouteCorpus.test.js: locks expectedRiskFloor and
    expectedFastPathEligible against staged deriveTaskRoute
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/benchmarks/v3Ceremony.test.js tests/index/v3RouteCorpus.test.js
  result: 10 pass / 0 fail
  output_excerpt: |
    ✓ tests/index/v3RouteCorpus.test.js (6 tests) 131ms
    ✓ tests/benchmarks/v3Ceremony.test.js (4 tests) 627ms
    Test Files  2 passed (2)
         Tests  10 passed (10)
  command: node scripts/bench/v3-ceremony.mjs
  result: exit 0 — JSON report, 28 cases, summary.delta { skills:0,
    helperCommands:0, advisoryBlocks:0, suppressed:12, elapsedMs:-18,
    fastPathEligibleCount:3 }; --tsv emits header + 28 rows + SUMMARY row
ISSUES: none — measured delta is real but modest (suppressed=12 across 3
  eligible cases; skills/helper/advisory unchanged since suppression is advisory
  text, not plan removal). That IS the FR-008 finding; harness reports it as-is.
HANDOFF_TO_REVIEWER: yes — STATUS DONE, reviewer phase per pipeline
NEXT: ready for review
## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same as reviewer — flagged per orchestrator, not refused)
VERIFICATION_RERUN:
  command: yarn vitest run tests/benchmarks/v3Ceremony.test.js tests/index/v3RouteCorpus.test.js
  result: 10 pass / 0 fail
  command: node scripts/bench/v3-ceremony.mjs [--tsv]
  result: exit 0 — JSON report 28 cases, delta.suppressed=12, eligible=3; TSV header + 28 rows + SUMMARY
TEST_PLAN_COVERAGE: all-followed — cases 1,2,4,5 in v3Ceremony.test.js; case 3 in v3RouteCorpus.test.js per executor's-choice note; RED_OUTPUT shows real MODULE_NOT_FOUND failures
FINDINGS:
  critical: none
  important: none
  minor:
    - file: scripts/bench/v3-ceremony.mjs:176 — `delta.elapsedMs` is single-run wall-clock noise (-18ms); fine as an informational field but must not be read as signal. Consider a comment or median-of-N if it ever gates anything.
    - file: tests/benchmarks/v3Ceremony.test.js:63-66 — hard-codes corpus target names (`src/index/taskRouting.js`, `CHANGELOG.md`); a corpus rename breaks this test for unrelated reasons. Deriving absent-target rows from the fixture would decouple it.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor self-reported devin/swe-2, identical to reviewer model — model isolation unverified this cycle (orchestrator-directed); human please confirm before merge. Harness is genuinely measurement-only: tmpdir writes cleaned in finally, per-case + top-level error capture, exit 0 always.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists; reviewer-tier contract unsatisfiable. Approved by the operator for cycle C47 (same authorization as the PLAN.md override).
