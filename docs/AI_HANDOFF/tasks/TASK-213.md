# TASK-213 — Benchmark scorecard aggregation (DOC-301)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-001, §FR-002
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend `scripts/bench/runGold.mjs` from per-case table to an aggregated scorecard: exported `summarizeResults(results)` + `--json <path>` machine output so CI-3xx can gate cycle-over-cycle.

## Target Files

- `scripts/bench/runGold.mjs` — add `anchorHits`/`anchorMisses` to `runGoldCase` result; add exported `summarizeResults`; totals block in `printScorecard`; `--json <path>` CLI flag writing `{ generatedAt, results, summary }`.
- `tests/scripts/benchSkeleton.test.js` — extend with aggregation + json-flag cases.

## Progress

(planner: executor appends milestone entries per RULES.md — first entry before first edit)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `summarizeResults` computes passRate/modeAccuracy/anchorPrecision/anchorRecall/meanBudgetUsedPct on a 3-result fixture | exact fractions (e.g. 2/3 pass, precision/recall per anchor sets) | hand-built `results` array (pure fn, no fs) |
| 2 | edge | `summarizeResults` on empty `results` | returns zeros/`null`s without divide-by-zero throw | `[]` |
| 3 | edge | result with `expectedAnchors: []` and `anchors: []` | anchorPrecision/Recall treated as 1 (or excluded — spec it; pick: excluded from mean, note in code) | fixture with empty anchor sets |
| 4 | unit | `runGoldCase` returns `anchorHits`/`anchorMisses` | hit/miss arrays partition `expectedAnchors` | stub `compileContext` returning packet with partial anchors (existing test style) |
| 5 | edge | `--json` flag writes parseable JSON with `results`+`summary`; bad path → stderr + exitCode 1 | file exists & shape matches; failure path non-zero exit | tmpdir; spawn or call `runGold`+writer path |

## Test Files

- `tests/scripts/benchSkeleton.test.js` — all cases above (extends existing describe blocks).

## Verification Commands

```bash
yarn test tests/scripts/benchSkeleton.test.js
node scripts/bench/runGold.mjs --json .cache/bench/scorecard.json   # smoke: table + file
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `runGold` bare invocation output unchanged except added totals block; exit code contract preserved (0 only when all pass).
- [ ] `summarizeResults` exported + documented (JSDoc one-liner).
- [ ] Không regression ở suite liên quan (`yarn test tests/scripts/`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — extends existing `runGoldCase(projectRoot, testCase, { compileContext, routeTask })` internals only.
- Produces: `summarizeResults(results) → { total:number, passed:number, passRate:number, modeAccuracy:number, anchorPrecision:number, anchorRecall:number, meanBudgetUsedPct:number }` (CI-3xx gating input); per-case result gains `anchorHits: string[]`, `anchorMisses: string[]`.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
