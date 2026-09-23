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
