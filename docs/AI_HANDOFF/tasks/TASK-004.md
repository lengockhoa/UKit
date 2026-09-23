# TASK-004 — Monotonic escalation lite (M01.4')

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005; §7 data model
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add a risk-evidence escalation source to the mirror router: `computeRiskEscalation`
merges `risk-floor`/`stuck-risk` signals with the persisted previous route state —
monotonic (never de-escalates), idempotent (replay = no-op), per-source flags — and on
`level: 'high'` raises the effective tier cap to `smart` and escalates one rung
immediately. Persisted via `compactRouteSummary` so the Stop gate (TASK-005) can re-check.

## Target Files

- `templates/.claude/ukit/index/route-task.mjs` — add `computeRiskEscalation` (export it
  for tests); extend `applyEscalationToRouteSummary` (cap→`smart` + threshold-satisfied on
  `high`, `escalationReason` prefixed `risk-floor:`); merge previous
  `riskEscalation` in `finalizeTaskRoute` and the cached-route rescue path; add
  `riskEscalation` to `compactRouteSummary`; append `escalate=<level>(<sources>)` to
  `routeSummary.line` in `finalizeTaskRoute` and the cached-route rescue path when
  level ≠ `none` (buildRouteSummary runs before riskEscalation exists — SPEC FR-005);
  honor `routing.escalation.sources.<source>: false` per-source flags.

## Progress

- 2026-09-23T15:16:13+0700 · milestone: green — all 8 cases pass · last-green: vitest 133/133 (routeTaskRiskEscalation 9, taskRouting 93, executionContractSync 31) · files: templates/.claude/ukit/index/route-task.mjs, tests/index/routeTaskRiskEscalation.test.js · drift: none
## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | risk-floor escalates immediately | routeSummary with `riskFloor.floor:'high-risk'` + `modelTier:'lite'` → `riskEscalation.level==='high'`, `sources` ⊇ `['risk-floor']`, `escalatedTier==='code'` (one rung), `escalationReason` starts `risk-floor:` | direct `computeRiskEscalation`/`applyEscalationToRouteSummary` calls, `routing.escalation.stage:'shadow'` |
| 2 | unit (happy) | cap raised to smart | config `orchestration.escalation.cap:'code'` + level `high` → escalation may reach `smart` | same |
| 3 | edge (monotonic) | no de-escalation | previous `{level:'high',sources:['risk-floor']}` + current signals empty → stays `{level:'high',sources:['risk-floor']}` | direct call |
| 4 | edge (idempotent) | replay is a no-op | same current+previous inputs twice → identical `riskEscalation` object (deep-equal) | direct call |
| 5 | edge (boundary) | stage off → null, even with previous state | `routing.escalation.stage:'off'` + high-risk floor → `null`, no `riskEscalation`/`escalate=` emitted; same with `previousRouteSummary.riskEscalation:{level:'high'}` → still `null` (stage flip-off drops the field — SPEC FR-005) | direct call |
| 6 | edge (per-source flag) | disabled source ignored | `routing.escalation.sources['risk-floor']: false` + high-risk floor → source absent, level not raised by it | direct call |
| 7 | unit (persistence) | survives compaction | `compactRouteSummary({riskEscalation:{level:'high',sources:['risk-floor']}, …})` output retains `riskEscalation` | direct call |
| 8 | unit (happy) | escalate= segment emitted on line | `routeTask` on seeded fixture with `.ukit/storage/config.json` `routing.escalation.stage:'shadow'` + prompt `drop the sessions table` + target `migrations/0042.sql` → `routeSummary.line` contains `escalate=high(risk-floor)` | end-to-end `routeTask` (pattern: `routeTaskUserLayer.test.js` `routeFindCause`) |

## Test Files

- `tests/index/routeTaskRiskEscalation.test.js` — NEW file; imports from
  `templates/.claude/ukit/index/route-task.mjs` (same import pattern as
  `tests/index/routeTaskAtomicWrites.test.js`).

## Verification Commands

```bash
yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/index/taskRouting.test.js tests/consistency/executionContractSync.test.js
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria
- [ ] All 8 test cases PASS.
- [ ] `computeRiskEscalation` exported; monotonic + idempotent proven by tests 3–4.
- [ ] `riskEscalation` present in `compactRouteSummary` output (Stop-gate carrier).
- [ ] `escalate=<level>(<sources>)` segment emitted on the route line when level ≠ `none` (test 8).
- [ ] Stage `off` → no `riskEscalation` field, no `escalate=` segment, byte-identical.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (shares `route-task.mjs`; consumes `resolveRouteStage` mirror + `routeSummary.riskFloor`)

## Interfaces

- Consumes: `resolveRouteStage(config, 'escalation')` (mirror copy from TASK-002);
  `routeSummary.riskFloor` (TASK-002); `resolveEscalationSettings`,
  `applyEscalationToRouteSummary`, `compactRouteSummary`, `finalizeTaskRoute` (existing).
- Produces: `computeRiskEscalation({routeSummary, previousRouteSummary, config}) →
  {level, sources} | null`; `routeSummary.riskEscalation = {level: 'none'|'elevated'|'high',
  sources: string[]}` persisted in route state — consumed by TASK-005 Stop re-check.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Mirror-only by design: `computeEscalation`/`advanceContinuationState`/`compactRouteSummary`
exist only in `route-task.mjs` (src `deriveTaskRoute` has no continuation-advance path).
Sources are `risk-floor` + `stuck-risk` only — a verification-failure source would need a
ledger read on the deadline-guarded route path (rejected, SPEC §14). Cut per V3: no plan
invalidation, no persisted history, no budget recompile.

### 2026-09-23 · planner R1 revision · devin/swe-2
Plan-review fixes: added test 8 asserting the `escalate=high(risk-floor)` line segment
end-to-end via `routeTask` (review gap — no case covered segment emission); test 5 now
also covers stage-off WITH a persisted previous `riskEscalation` (SPEC FR-005 pins
`null` unconditionally on stage `off` — the field is dropped, not carried forward).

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
- EXECUTOR_SUBAGENT: omp:ExecT004-2
- RED_OUTPUT: `TypeError: computeRiskEscalation is not a function` — 9/9 tests failed on first run (export absent pre-implementation)

STATUS: DONE
SUMMARY: Added `computeRiskEscalation` (monotonic, idempotent, per-source flags, stage-off → null) to `route-task.mjs`; extended `computeEscalation`/`applyEscalationToRouteSummary` so `level:'high'` raises the effective cap to `smart` and treats the repeat-count threshold as satisfied (`escalationReason` prefixed `risk-floor:`); merged `previousRouteSummary.riskEscalation` in `finalizeTaskRoute` and the cached-route rescue path; added `riskEscalation` to the `compactRouteSummary` whitelist; appended `escalate=<level>(<sources>)` to `routeSummary.line` on both paths (strip-then-append keeps replay idempotent).
TEST_PLAN_FOLLOWED: task §Test Cases — all 8 cases implemented (9 test fns; case 5 split stage-off assertions, plus a stuck-risk source case)
FILES_CHANGED:
  - templates/.claude/ukit/index/route-task.mjs: computeRiskEscalation + appendRiskEscalationSegment added; computeEscalation risk-driven branch (cap→smart, threshold satisfied, risk-floor: reason); applyEscalationToRouteSummary + compactRouteSummary exported; finalizeTaskRoute + rescue path merge riskEscalation and append escalate= segment
  - tests/index/routeTaskRiskEscalation.test.js: NEW — 9 tests covering all 8 required cases
TESTS_ADDED:
  - tests/index/routeTaskRiskEscalation.test.js: risk-floor immediate escalation; cap raised to smart; stuck-risk source; monotonic no-de-escalation; idempotent replay; stage-off null (incl. persisted previous); per-source flag; compaction persistence; end-to-end escalate= segment via routeTask
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/routeTaskRiskEscalation.test.js tests/index/taskRouting.test.js tests/consistency/executionContractSync.test.js
  result: 133 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/consistency/executionContractSync.test.js (31 tests) 33ms
    ✓ tests/index/routeTaskRiskEscalation.test.js (9 tests) 217ms
    ✓ tests/index/taskRouting.test.js (93 tests) 1189ms
    Test Files  3 passed (3)
    Tests  133 passed (133)
ISSUES: none — note: `risk-floor:` reason prefix applied literally per SPEC FR-005 even when only `stuck-risk` fires (spec pins the prefix); per-source flags gate current detection only, previous sources union through per spec.
HANDOFF_TO_REVIEWER: yes — STATUS DONE, task status set to pending_review
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/index/taskRouting.test.js tests/consistency/executionContractSync.test.js
  result: 133 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 8 cases implemented as 9 tests (case 5 split stage-off assertions; +stuck-risk source case); RED_OUTPUT is a real failure (TypeError: computeRiskEscalation is not a function, 9/9 red)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: templates/.claude/ukit/index/route-task.mjs:1548 — rescuedRouteSummary is the compacted persisted summary and `riskFloor` is not in the compactRouteSummary whitelist, so `risk-floor` cannot re-detect on the rescue path; previous `riskEscalation.sources` still union through and SPEC §10 blesses absent→none, so impact is limited to stage-flip-on rescues of pre-C47 routes.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: executor model unverified — EXECUTOR_MODEL self-reports devin/swe-2, identical to reviewer; batch instruction directs flag-only (no refusal). Human, please confirm before merge.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists; reviewer-tier contract unsatisfiable. Approved by the operator for cycle C47 (same authorization as the PLAN.md override).
