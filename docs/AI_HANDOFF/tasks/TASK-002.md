# TASK-002 — riskFloor + reason codes (M01.2')

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, FR-003; §7 data model
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit `riskFloor: none | high-risk` + reason codes on the route (top-level additive field +
C01 `evidence.riskSignals`/`execution.riskFloor`/`ceremonyBudget.limits`), driven by the
hard signals in SPEC §5 FR-003, behind `routing.rigor.stage` (and shared-gated with the
fastPath/escalation stages per SPEC).

## Target Files

- `src/index/taskRouting.js` — add `ROUTE_RISK_REASON_CODES` (frozen), `resolveRouteStage(config, key)`, `deriveRiskFloor({...})`; populate `routeSummary.riskFloor` in `buildRouteSummary`; extend `buildResolvedRouteFields` (`execution.riskFloor`, `evidence.riskSignals`, `ceremonyBudget.limits` = numeric contract fields only); extend `validateResolvedRoute` (riskFloor enum + riskSignals membership); add `risk=` line segment per SPEC FR-003.
- `templates/.claude/ukit/index/route-task.mjs` — literal mirror of every addition above (parity-locked; this file cannot import `src/`).

## Progress
- 2026-09-23T14:54:30+0700 · milestone: riskFloor + reason codes · last-green: vitest 150/150 (taskRouting + resolvedRouteContract + executionContractSync) · files: src/index/taskRouting.js, templates/.claude/ukit/index/route-task.mjs, tests/index/taskRouting.test.js, tests/index/resolvedRouteContract.test.js, tests/consistency/executionContractSync.test.js · drift: test files are the task's declared ## Test Files

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | each floor-raising signal produces its code + `high-risk` | prompt `drop the sessions table` + target `migrations/0042_drop_sessions.sql` → codes ⊇ {`destructive-action`,`schema-change`} (prompt fires `destructive-action`; the migrations/ target fires `schema-change`), floor `high-risk`; target `.claude/hooks/x.sh` → `shared-impact`; `package.json` target → `public-contract`; `discover-security` skill → `security-sensitive`; `templates/.claude/` target → `cross-engine` | `deriveRiskFloor` direct calls |
| 2 | unit (happy) | informational codes never raise floor | local `src/x.js` target + `contextPreview` `{analogFiles:['src/y.js']}` → floor `none`, codes ⊇ {`explicit-local-target`,`established-precedent`} | `deriveRiskFloor` direct call |
| 3 | unit (happy) | stage-on route carries field + segment | `rigor.stage:'shadow'` + prompt `drop the sessions table` + target `migrations/0042_drop_sessions.sql` → `routeSummary.riskFloor.floor==='high-risk'`, line contains `risk=high-risk(schema-change,destructive-action)` (floor-raising codes only, table order); `routeSchema` on → `evidence.riskSignals` populated, `ceremonyBudget.limits` has contract numbers | `deriveTaskRoute` with inline `runtimeConfig` |
| 4 | edge (malformed input) | malformed stage resolves `off` | `routing.rigor.stage: 42` → no `riskFloor` key on routeSummary, no throw | inline `runtimeConfig` |
| 5 | edge (boundary) | all stages off → byte-identical | no `riskFloor`/`evidence.riskSignals`/`execution.riskFloor` keys; `ceremonyBudget.limits` stays `{}` | `deriveTaskRoute`, default config |
| 6 | edge (validator) | validator rejects unknown reason code | `evidence.riskSignals: ['bogus']` → `validateResolvedRoute` error; `execution.riskFloor: 'R3'` → error | `validateResolvedRoute` direct call |

## Test Files

- `tests/index/taskRouting.test.js` — cases 1–5 (match existing `deriveTaskRoute` fixture pattern: `tmpDir` + `seedOrchestrationLadderFixtureProject`).
- `tests/index/resolvedRouteContract.test.js` — case 6 + C01 field assertions (match existing validator test style).
- `tests/consistency/executionContractSync.test.js` — extend the v3-advisory-blocks describe to lock the new mirrored exports (`ROUTE_RISK_REASON_CODES`, `resolveRouteStage`, `deriveRiskFloor`) if the file's existing pattern supports it; otherwise parity is covered by the literal-mirror convention.

## Verification Commands

```bash
yarn vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria

- [ ] All 6 test cases PASS.
- [ ] `ROUTE_RISK_REASON_CODES` contains exactly the 8 codes in SPEC §5 FR-003.
- [ ] `routeSummary.riskFloor` emitted iff any of rigor/fastPath/escalation stages ≠ `off`.
- [ ] Stage `off` → byte-identical route (case 5).
- [ ] Mirror literal parity holds (executionContractSync green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (stage keys must exist in config defaults/validation)

## Interfaces

- Consumes: `routing.{rigor,fastPath,escalation}.stage` config keys (TASK-001);
  `isSharedImpactFile(filePath)` from `src/index/impactCatalog.js` (mirror has its own copy).
- Produces: `resolveRouteStage(config, key) → 'off'|'shadow'|'canary'|'default'`
  (consumed by TASK-003, TASK-004 mirror); `deriveRiskFloor({promptText, commandText,
  targetFile, executionMode, activeSkillIds, contextPreview}) → {floor, codes}`;
  `routeSummary.riskFloor = {floor, codes}` (consumed by TASK-003 eligibility and
  TASK-004 escalation source `risk-floor`).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
`riskFloor` is top-level (not only inside C01 groups) because fastPath/escalation stages
must read it when `routeSchema` is `off` — see SPEC §14. `execution.rigor` stays `null`
deliberately; do not revive R0–R4. `ceremonyBudget.consumed` stays `{}` — C02 counters
are cut.

### 2026-09-23 · planner R1 revision · devin/swe-2
Plan-review fixes: test 1 pairs the `drop` prompt with a `migrations/` target so
`schema-change` fires via the real detector (prompt alone only yields
`destructive-action`); test 2 uses `analogFiles` (the real preview field — no
`relatedFiles` exists); test 3 asserts the exact `risk=high-risk(<codes>)` segment
format pinned in SPEC FR-003.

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

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT002-2
RED_OUTPUT: |
  13 failed | 137 passed (150) — all new riskFloor tests fail on missing exports
  (deriveRiskFloor/resolveRouteStage/ROUTE_RISK_REASON_CODES undefined) plus the
  two pre-existing tests pinning the old execution/ceremonyBudget shape:
  × riskFloor + reason codes (FR-002/FR-003) > resolveRouteStage > resolves each stage key and degrades absent/malformed to off
  × riskFloor + reason codes (FR-002/FR-003) > deriveRiskFloor > freezes exactly the eight reason codes in SPEC table order
  × riskFloor + reason codes (FR-002/FR-003) > deriveRiskFloor > each floor-raising signal produces its code and a high-risk floor
  × riskFloor + reason codes (FR-002/FR-003) > deriveRiskFloor > informational codes never raise the floor
  × riskFloor + reason codes (FR-002/FR-003) > deriveTaskRoute — stage-gated emission > stage-on route carries riskFloor, the risk= segment, and C01 fields
  × riskFloor + reason codes (FR-002/FR-003) > deriveTaskRoute — stage-gated emission > all stages off stays byte-identical — no risk fields anywhere
  × riskFloor fields (FR-003) > populates execution.riskFloor, evidence.riskSignals, and ceremonyBudget.limits
  × riskFloor fields (FR-003) > routeSchema on without a risk stage keeps riskFloor null and limits empty
  × riskFloor fields (FR-003) > validator rejects unknown reason codes and impossible floors
  × riskFloor fields (FR-003) > validator accepts every shipped reason code
  × route schema stage on — additive grouped fields > emits the C01 groups while retaining every legacy field
  × validateResolvedRoute > rejects impossible enum values
  × route-task.mjs v3 advisory blocks > mirrors the riskFloor vocabulary and helpers (FR-002/FR-003)
SUMMARY: Implemented FR-002/FR-003 — ROUTE_RISK_REASON_CODES (frozen, 8 codes, table order), resolveRouteStage(config, key), deriveRiskFloor({...}) → {floor, codes}; routeSummary.riskFloor emitted iff any of rigor/fastPath/escalation stages ≠ off; C01 execution.riskFloor + evidence.riskSignals + ceremonyBudget.limits (numeric contract fields only) when routeSchema also on; risk=<floor>(<codes>) line segment; validator extended. Literal mirror in route-task.mjs.
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 cases implemented (1-5 in taskRouting.test.js, 6 + C01 assertions in resolvedRouteContract.test.js, mirror parity in executionContractSync.test.js)
FILES_CHANGED:
  - src/index/taskRouting.js: ROUTE_RISK_FLOORS/ROUTE_RISK_REASON_CODES/ROUTE_RISK_FLOOR_RAISING_CODES/ROUTE_RISK_ENGINES, resolveRouteStage, deriveRiskFloor, formatRiskFloorSegment; buildResolvedRouteFields gains riskFloor param (execution.riskFloor, evidence.riskSignals, ceremonyBudget.limits); validateResolvedRoute gains riskFloor enum + riskSignals membership checks; buildRouteSummary computes stage-gated riskFloor + risk= segment + top-level field
  - templates/.claude/ukit/index/route-task.mjs: literal mirror of all of the above (buildNormalizedRouteSignalText in place of buildRouteSignalText)
  - tests/index/taskRouting.test.js: new describe 'riskFloor + reason codes (FR-002/FR-003)' — cases 1-5
  - tests/index/resolvedRouteContract.test.js: execution expectation gains riskFloor:null; validator mutation row; new describe 'riskFloor fields (FR-003)' — case 6 + C01 assertions
  - tests/consistency/executionContractSync.test.js: new it 'mirrors the riskFloor vocabulary and helpers (FR-002/FR-003)' in the v3-advisory-blocks describe
TESTS_ADDED:
  - tests/index/taskRouting.test.js: resolveRouteStage (1), deriveRiskFloor (3), deriveTaskRoute stage-gated emission (3)
  - tests/index/resolvedRouteContract.test.js: riskFloor fields (4)
  - tests/consistency/executionContractSync.test.js: mirror parity (1)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
  result: 150 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/index/resolvedRouteContract.test.js (33 tests) 39ms
    ✓ tests/consistency/executionContractSync.test.js (31 tests) 86ms
    ✓ tests/index/taskRouting.test.js (86 tests) 1053ms
    Test Files  3 passed (3)
    Tests  150 passed (150)
ISSUES: none — interpretation note: ceremonyBudget.limits populates only when riskFloor is computed (a risk stage on) AND routeSchema on; routeSchema-on-alone keeps limits {} (pinned by test).
HANDOFF_TO_REVIEWER: yes — STATUS DONE, file-based review handoff per pipeline
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — unverified, see NOTES)
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
  result: 157 pass / 0 fail (executor reported 150; +7 from concurrently-landed sibling tasks)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 in taskRouting.test.js, case 6 + C01 in resolvedRouteContract.test.js, mirror parity in executionContractSync.test.js; 3 edge cases (malformed stage, byte-identical-off, validator rejection); RED_OUTPUT contains real failing-test names
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/index/taskRouting.js:158 — ROUTE_RISK_FLOORS exported beyond the task's declared interface list; required by validateResolvedRoute, convention-consistent with sibling vocab Sets. No action needed.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor self-reported devin/swe-2, identical to the reviewer gateway model — per run directive this is flagged as executor-model-unverified rather than refused; human please confirm model isolation before merge. Detector regexes verified verbatim against SPEC §5 FR-003 table; risk= segment prints floor-raising codes only on high-risk, informational on none; stage-off path confirmed byte-identical by test.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists; reviewer-tier contract unsatisfiable. Approved by the operator for cycle C47 (same authorization as the PLAN.md override).
