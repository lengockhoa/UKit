# TASK-213 — Benchmark scorecard aggregation (DOC-301)

- Status: `pending_review`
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

- 2026-09-19 executor: TDD RED (7 failing) → GREEN (10/10 pass); `--json` smoke verified both happy path and ENOENT failure path; tests/scripts/ suite green (18/18).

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

## Executor Report

- EXECUTOR_TOOL: Claude Code (API harness, direct main-session execution)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none
- RED_OUTPUT (excerpt): `FAIL tests/scripts/benchSkeleton.test.js` — 7 failed | 3 passed (10); `summarizeResults`/`writeScorecardJson` not exported, `anchorHits`/`anchorMisses`/`expectedAnchors` missing on result, no `totals:` block, `--json` flag unhandled.

### Implementation notes

- `runGoldCase` result gains `anchorHits`, `anchorMisses`, `expectedAnchors` (hit/miss partition of `expectedAnchors`).
- `summarizeResults(results)` exported pure fn → `{total, passed, passRate, modeAccuracy, anchorPrecision, anchorRecall, meanBudgetUsedPct}`; pooled precision = hits/found, recall = hits/expected; empty-anchor cases contribute 0 to denominators; null (not 0/NaN) when denominators are 0.
- `writeScorecardJson(path, results)` exported; writes pretty `{generatedAt, results, summary}`.
- `printScorecard` adds `totals:` line after `scorecard:` (table + scorecard line unchanged); `--json <path>` CLI flag writes JSON after table; write failure → `[bench] <err>` on stderr + exit 1. Exit-code contract preserved (0 only when all pass).

### Verification output

```
vitest run tests/scripts/benchSkeleton.test.js
✓ tests/scripts/benchSkeleton.test.js (10 tests) 252ms
Test Files 1 passed (1) | Tests 10 passed (10)

vitest run tests/scripts/
Test Files 4 passed (4) | Tests 18 passed (18)

node scripts/bench/runGold.mjs --json .cache/bench/scorecard.json
scorecard: 5/5 passed
totals: passRate: 100.0% | modeAccuracy: 100.0% | anchorPrecision: 5.4% | anchorRecall: 100.0% | meanBudgetUsedPct: 66.3%
[bench] scorecard JSON written: .../.cache/bench/scorecard.json
```

(First smoke run without `mkdir -p .cache/bench` correctly exercised the failure path: `[bench] ENOENT ...` + exit 1.)

### Files changed

- `scripts/bench/runGold.mjs`
- `tests/scripts/benchSkeleton.test.js`
- `docs/AI_HANDOFF/tasks/TASK-213.md` (status + this report)
- `docs/AI_HANDOFF/INDEX.md` (row → pending_review)

## Reviewer Verdict

- REVIEWER_MODEL: claude-opus-4 — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 285cbb6

### Verification (fresh re-runs on main)

- `yarn test tests/scripts/benchSkeleton.test.js` → 10/10 PASS.
- `yarn test tests/scripts/` → 18/18 PASS (AC regression net).
- `node scripts/bench/runGold.mjs --json .cache/bench/scorecard.json` → table + `totals:` line + pretty JSON written; shape verified: `{generatedAt, results[5], summary{total,passed,passRate,modeAccuracy,anchorPrecision,anchorRecall,meanBudgetUsedPct}}`.
- Failure path re-run directly (unpiped): `--json /nonexistent-dir/x.json` → `[bench] ENOENT ...` + exit 1 — contract per FR-002.
- Bare-invocation contract preserved: `scorecard:` line format unchanged; exit 0 only when all cases pass.

### Findings

- FR-001/002 conformant: `summarizeResults` exported, pure, JSDoc'd; pooled precision = hits/found, recall = hits/expected; empty-anchor cases excluded from denominators (spec-consistent "pick: excluded"); `anchorHits`/`anchorMisses`/`expectedAnchors` added to per-case result.
- Minor (non-blocking): `passRate` returns `0` on empty results while the other aggregates return `null` — asymmetric but matches the declared JSDoc shape and the task's "zeros/nulls" allowance.
- Minor (non-blocking): `--json` as the last arg with no value silently no-ops rather than erroring — acceptable CLI leniency, consistent with existing `--corpus`/`--project` handling.
- No new deps; no unrelated changes.
