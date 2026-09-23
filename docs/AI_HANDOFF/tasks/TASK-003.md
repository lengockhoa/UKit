# TASK-003 — Fast Path enforcement (M01.3')

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004; §7 data model
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit `routeSummary.fastPath` + a `suppress:` route-line segment for eligible
`tiny-fix`/`local-fix` routes behind `routing.fastPath.stage` — the advisory half of Fast
Path (the state-checked half, completion evidence, already rides the Stop gate).

## Target Files

- `src/index/taskRouting.js` — add `deriveFastPath({executionMode, targetFile, riskFloor, verificationRecommendation, contextPreview})`; emit `routeSummary.fastPath` + `fastPath=on | suppress: …` line segment in `buildRouteSummary` per SPEC FR-004.
- `templates/.claude/ukit/index/route-task.mjs` — literal mirror (parity-locked).

## Progress
- 2026-09-23T15:05:00+07:00 · milestone: FR-004 fastPath eligibility + suppress segment · last-green: vitest tests/index/taskRouting.test.js + resolvedRouteContract.test.js + executionContractSync.test.js — 157/157 pass · files: src/index/taskRouting.js, templates/.claude/ukit/index/route-task.mjs, tests/index/taskRouting.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | eligible local-fix emits fastPath + suppress segment | `local-fix` + target `src/pages/AdminHome.js` + floor `none` → `routeSummary.fastPath.eligible === true`, `suppressed` = `['design','smart','subagents','broad-verify']`, line contains `fastPath=on` and `suppress: design,smart,subagents,broad-verify` | `deriveTaskRoute`, `runtimeConfig` with `routing.fastPath.stage:'shadow'` + `rigor.stage:'shadow'` |
| 2 | unit (happy) | eligible tiny-fix emits same | `tiny-fix` + explicit target → `eligible === true` | same |
| 3 | edge (risk boundary) | risk-floor blocks eligibility | same prompt but target `.claude/hooks/skill-router.sh` (shared-impact → floor `high-risk`) → `eligible === false`, no `fastPath=`/`suppress:` segment | same |
| 4 | edge (missing data) | no target → ineligible | `targetFile: null` and no context primaryTargets → `eligible === false`, field still set, line silent | same |
| 5 | edge (boundary) | stage off → silent | `fastPath.stage:'off'` → no `fastPath` key, no segment, byte-identical | default config |
| 6 | edge (non-fast lane) | local-build never eligible | `local-build` route → `eligible === false` even with local target | same |

## Test Files

- `tests/index/taskRouting.test.js` — cases 1–6 (existing `tmpDir` + seeded fixture pattern).

## Verification Commands

```bash
yarn vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria

- [ ] All 6 test cases PASS.
- [ ] `deriveFastPath` exported from `taskRouting.js` and mirrored in `route-task.mjs`.
- [ ] Eligible routes emit `fastPath=on | suppress: design,smart,subagents,broad-verify (<reasons>)`; ineligible routes emit no segment but keep the field for telemetry.
- [ ] Stage `off` → byte-identical route.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (consumes `resolveRouteStage` + `routeSummary.riskFloor`; shares target files)

## Interfaces

- Consumes: `resolveRouteStage(config, 'fastPath')`; `routeSummary.riskFloor = {floor, codes}`; `isSharedImpactFile` (both from TASK-002 / existing).
- Produces: `deriveFastPath({...}) → {eligible, suppressed, reasons} | null`;
  `routeSummary.fastPath = {eligible, suppressed, reasons, stage}` — consumed by TASK-007
  harness for the ceremony delta.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Depends on TASK-002 for two reasons: the shared target files (same-wave collision) AND
the `riskFloor` input to eligibility. The `suppress:` list is fixed text per SPEC — do not
make it configurable. Ineligible emits no line segment deliberately (SPEC §14).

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

- EXECUTOR_TOOL: omp (Oh My Pi)
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:ExecT003-2
- RED_OUTPUT: `vitest run tests/index/taskRouting.test.js -t 'Fast Path'` → 6 failed / 1 passed (stage-off case passes trivially pre-impl); representative: `TypeError: Cannot read properties of undefined (reading 'eligible')` at `route.routeSummary.fastPath.eligible` — field absent before implementation.
- STATUS: DONE
- SUMMARY: `deriveFastPath` exported from `src/index/taskRouting.js` and mirrored in `route-task.mjs`; `buildRouteSummary` emits `routeSummary.fastPath = {eligible, suppressed, reasons, stage}` whenever `routing.fastPath.stage != off` and adds `fastPath=on | suppress: design,smart,subagents,broad-verify (<reasons>)` to the route line only for eligible routes. Stage off → no field, no segment, byte-identical.
- TEST_PLAN_FOLLOWED: task §Test Cases — all 6 covered + 1 added unit case (null-without-riskFloor + reasons filtering on `deriveFastPath` directly).
- FILES_CHANGED:
  - src/index/taskRouting.js: FAST_PATH_* constants; `deriveFastPath` + `formatFastPathSegment`; `buildRouteSummary` fastPath field + line segment.
  - templates/.claude/ukit/index/route-task.mjs: literal mirror of the same.
  - tests/index/taskRouting.test.js: `deriveFastPath` import + `Fast Path enforcement (FR-004)` describe (7 tests).
- TESTS_ADDED:
  - tests/index/taskRouting.test.js: deriveFastPath null/reasons unit; eligible local-fix emits field+segment; eligible tiny-fix; risk-floor blocks; no-target ineligible; stage-off byte-identical; local-build never eligible.
- VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
  result: 157 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/index/resolvedRouteContract.test.js (33 tests) 43ms
    ✓ tests/consistency/executionContractSync.test.js (31 tests) 95ms
    ✓ tests/index/taskRouting.test.js (93 tests) 1173ms
    Test Files  3 passed (3)
    Tests  157 passed (157)
- ISSUES: Spec ambiguity resolved — `suppressed` is `[]` when ineligible (SPEC lists the fixed array unconditionally, but emitting a suppression list on a non-suppressing route would be false telemetry; TASK-007's ceremony delta reads this field). Case-1 fixture seeds `src/pages/AdminHome.test.js` so `verificationRecommendation.commands` is non-empty — local-fix policy is `targeted-if-covered`, so commands stay empty without a related test and eligibility would fail the verification clause. Milestone commit 0bea58fa on handoff/task-003.
- HANDOFF_TO_REVIEWER: yes — DONE with fresh PASS output; reviewer picks up pending_review.
- NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — unverified, see NOTES)
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
  result: 157 pass / 0 fail (matches executor report exactly)
TEST_PLAN_COVERAGE: all-followed — cases 1-6 all present in tests/index/taskRouting.test.js `Fast Path enforcement (FR-004)` describe + 1 extra deriveFastPath unit (null riskFloor, reasons filtering); ≥2 edge cases satisfied (risk-floor blocks, no-target, stage-off byte-identical, local-build); RED_OUTPUT contains real failing-test output (TypeError on absent field, 6 failed/1 passed)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/index/taskRouting.js:295,302 — spec-literal gap: `hasLocalTarget` accepts `primaryTargets.length === 1` but the shared-impact guard checks only `targetFile`; when targetFile is null and the index query returns exactly one shared-impact file (e.g. `.claude/hooks/*`), the route can emit `fastPath=on` on a shared-impact target. Narrow advisory-only path; SPEC FR-004 wording is the source — flag for spec amendment (check effective target), not executor rework.
    - file: src/index/taskRouting.js:305 — `suppressed` is `[]` when ineligible vs SPEC's unconditional fixed array; executor documented the deviation (false-telemetry rationale) and it is the more defensible reading. No action.
    - file: src/index/taskRouting.js:321 — stray double blank line after formatFastPathSegment. Cosmetic.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor self-reported devin/swe-2, identical to the reviewer gateway model — per run directive flagged as executor-model-unverified rather than refused; human please confirm model isolation before merge. deriveFastPath verified identical between src and route-task.mjs mirror (diff clean); eligibility predicate matches FR-004 clause-for-clause; stage-off byte-identical confirmed by test; suppressed list correctly hardcoded non-configurable per SPEC.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists; reviewer-tier contract unsatisfiable. Approved by the operator for cycle C47 (same authorization as the PLAN.md override).
