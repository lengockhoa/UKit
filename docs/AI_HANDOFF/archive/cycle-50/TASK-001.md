# TASK-001 — Decision table v2: riskFloor + hostCapabilities → tier/effort

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend `MODEL_TIER_BY_CONTRACT` into decision table v2 (V3_RESHAPE §5): a
deterministic resolver mapping `(executionMode, riskFloor, hostCapabilities)` to
`{tier, effort, advisoryOnly}`, emitted as `execution.effort` on the resolved
route, with the shipped mirror locked to identical behavior.

## Target Files

- `src/core/executionContracts.js` — add `ROUTE_EFFORTS`, `resolveModelTier()`; keep `MODEL_TIER_BY_CONTRACT` as base table.
- `src/index/taskRouting.js` — emit `execution.effort` via resolver; accept effort in `validateResolvedRoute`.
- `template_project/.claude/ukit/index/route-task.mjs` — literal copy of resolver + effort emission/validation.
- `.claude/ukit/index/route-task.mjs` — byte-identical twin of the template mirror.
- `tests/consistency/executionContractSync.test.js` — extend to lock mirror resolver outputs to canonical.
- `tests/core/decisionTableV2.test.js` — (new) resolver behavior tests.

## Progress

- 2026-09-23T21:14:59+0700 · milestone: green — decision table v2 landed · last-green: vitest run tests/core/decisionTableV2.test.js tests/consistency/executionContractSync.test.js tests/index/taskRouting.test.js tests/consistency/templateParity.test.js tests/index/resolvedRouteContract.test.js → 174/174 pass · files: src/core/executionContracts.js, src/index/taskRouting.js, template_project/.claude/ukit/index/route-task.mjs, .claude/ukit/index/route-task.mjs, tests/consistency/executionContractSync.test.js, tests/core/decisionTableV2.test.js, tests/index/resolvedRouteContract.test.js · drift: tests/index/resolvedRouteContract.test.js — execution-shape toEqual pin must carry the new effort field (contract change, unavoidable)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `resolveModelTier({executionMode:'local-fix', riskFloor:{floor:'none'}, hostCapabilities:{canBindModel:true,canBindEffort:true}})` | `{tier:'code', effort:'medium', advisoryOnly:false}` | canonical import |
| 2 | edge (boundary) | high-risk floor on `review-release` (already smart) | `{tier:'smart', effort:'high'}` — cap, no overflow | riskFloor `{floor:'high-risk'}` |
| 3 | edge (invalid input) | unknown mode `warp` | `{tier:null, effort:null, advisoryOnly:true}` | — |
| 4 | edge (missing caps) | hostCapabilities omitted | `advisoryOnly:true`, tier still resolved | — |
| 5 | unit (happy) | `buildResolvedRouteFields` emits `execution.effort` | effort ∈ ROUTE_EFFORTS, passes `validateResolvedRoute` | routingContext fixture per existing tests |
| 6 | regression (parity) | mirror `route-task.mjs` resolver vs canonical | identical outputs for all 7 modes × {none, high-risk} | extractObjectLiteral on mirror source |

## Test Files

- `tests/core/decisionTableV2.test.js` — cases 1–5.
- `tests/consistency/executionContractSync.test.js` — case 6 (extend existing describes).

## Verification Commands

```bash
yarn test tests/core/decisionTableV2.test.js
yarn test tests/consistency/executionContractSync.test.js
yarn test tests/index/taskRouting.test.js
yarn test tests/consistency/templateParity.test.js
```

## Acceptance Criteria

- [ ] `ROUTE_EFFORTS` + `resolveModelTier` exported from `src/core/executionContracts.js`.
- [ ] `execution.effort` present on resolved routes; `validateResolvedRoute` accepts `low|medium|high|null`.
- [ ] Mirror `route-task.mjs` (both copies) carries the literal resolver; sync test locks it.
- [ ] High-risk floor escalates tier one band (cap smart) + effort high; missing caps → advisoryOnly.
- [ ] All Verification Commands PASS; no regression in taskRouting tests.

## Dependencies

- (none)

## Interfaces

- Consumes: `MODEL_TIER_BY_CONTRACT`, `EXECUTION_CONTRACTS` (existing exports); `riskFloor` object shape `{floor:'none'|'high-risk', codes:string[]}` from `deriveRiskFloor`.
- Produces: `ROUTE_EFFORTS: Set<'low'|'medium'|'high'>`; `resolveModelTier({executionMode, riskFloor, hostCapabilities}) → {tier, effort, advisoryOnly}`; route field `execution.effort`.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Effort enum fixed to low/medium/high (SPEC §14). Mirror copy must be literal —
the sync test extracts `const contracts = {` by brace counting; keep the same
style for any new literal table so extraction keeps working.

### 2026-09-23 · planner · devin/swe-2 — task-budget validator dismissal
`task-budget-validator.mjs` verdict: `needs_breakdown` (6 target files > 3).
Dismissed: 2 of the 6 are byte-identical mirror twins (`template_project/` ↔
`.claude/`) that MUST ship in the same task or `templateParity` fails mid-wave;
the sync-test edit is inseparable from the source change it locks. Effective
novel-file count is 4.

---

<!--
Phase 3 executor append `## Executor Report` below this line.
-->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecTask001-2
SUMMARY: Implemented decision table v2 — `ROUTE_EFFORTS` + `resolveModelTier({executionMode, riskFloor, hostCapabilities})` in `src/core/executionContracts.js` (high-risk floor escalates tier one band capped at smart + effort 'high'; unknown mode → nulls + advisoryOnly; missing caps → advisoryOnly). `buildResolvedRouteFields` emits `execution.effort` and resolves `execution.modelTier` through the v2 table; `validateResolvedRoute` accepts effort ∈ low|medium|high|null. Literal mirror + byte-identical twin in both `route-task.mjs` copies; sync test locks mirror resolver outputs to canonical for all modes × floors × caps.
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 cases implemented (1–5 in tests/core/decisionTableV2.test.js, 6 in tests/consistency/executionContractSync.test.js)
FILES_CHANGED:
  - src/core/executionContracts.js: ROUTE_EFFORTS export, MODEL_TIER_ORDER/MODEL_TIER_EFFORT, resolveModelTier
  - src/index/taskRouting.js: import ROUTE_EFFORTS/resolveModelTier; buildResolvedRouteFields emits execution.effort + resolver tier; validateResolvedRoute effort check
  - template_project/.claude/ukit/index/route-task.mjs: ROUTE_EFFORTS, MODEL_TIER_ORDER/MODEL_TIER_EFFORT, exported resolveModelTier (base tier via shipped contracts table), effort emission + validation
  - .claude/ukit/index/route-task.mjs: byte-identical twin copy
  - tests/consistency/executionContractSync.test.js: new describe locking mirror ROUTE_EFFORTS + resolveModelTier outputs (7 modes + informational/warp/null × 4 floors × 4 caps)
  - tests/core/decisionTableV2.test.js: new — 11 tests covering cases 1–5
  - tests/index/resolvedRouteContract.test.js: execution-shape pin gains effort:'medium' (contract change)
TESTS_ADDED:
  - tests/core/decisionTableV2.test.js: 11 tests (resolver happy/boundary/invalid/missing-caps/unknown-floor/vocabulary + emission happy/high-risk/modeless/validator)
  - tests/consistency/executionContractSync.test.js: 2 tests (ROUTE_EFFORTS mirror, resolver parity matrix)
RED_OUTPUT: |
  × resolveModelTier — decision table v2 > resolves the base tier and effort for a normal-risk route
  × resolveModelTier — decision table v2 > escalates one band on a high-risk floor, capped at smart, effort high
  × resolveModelTier — decision table v2 > returns nulls + advisoryOnly for an unknown execution mode
  × resolveModelTier — decision table v2 > marks the decision advisoryOnly when host capabilities are missing
  × resolveModelTier — decision table v2 > marks advisoryOnly when the host cannot bind model or effort
  × resolveModelTier — decision table v2 > treats missing or unknown riskFloor as none
  × resolveModelTier — decision table v2 > maps every contract mode to a tier inside ROUTE_EFFORTS vocabulary
  × execution.effort emission (FR-002) > emits execution.effort in ROUTE_EFFORTS and passes validation
  × execution.effort emission (FR-002) > escalates execution.modelTier and effort on a high-risk floor
  × execution.effort emission (FR-002) > emits null effort for a modeless route and still validates
  × execution.effort emission (FR-002) > validator accepts every effort value and rejects unknown ones
  TypeError: resolveModelTier is not a function
  Test Files 1 failed (1) — Tests 11 failed (11)
  executionContractSync.test.js: 2 failed | 32 passed (mirror missing ROUTE_EFFORTS/resolveModelTier)
VERIFICATION:
  command: yarn test tests/core/decisionTableV2.test.js
  result: 11 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/decisionTableV2.test.js (11 tests) 7ms
    Test Files  1 passed (1)
    Tests  11 passed (11)
  command: yarn test tests/consistency/executionContractSync.test.js tests/index/taskRouting.test.js tests/consistency/templateParity.test.js tests/index/resolvedRouteContract.test.js
  result: 163 pass / 0 fail
  output_excerpt: |
    ✓ tests/index/resolvedRouteContract.test.js (33 tests) 80ms
    ✓ tests/consistency/executionContractSync.test.js (34 tests) 132ms
    ✓ tests/index/taskRouting.test.js (93 tests) 2097ms
    ✓ tests/consistency/templateParity.test.js (3 tests) 24ms
    Test Files  4 passed (4)
    Tests  163 passed (163)
ISSUES: none — worktree env repaired per C49 precedent (node_modules symlink + .claude/{hooks,ukit} copies; all gitignored, never enter diff). Decision recorded in Discussion: execution.modelTier emits the resolver's (escalated) tier per FR-002 "resolved via the v2 table" + SPEC §4 "high-risk floors escalate both".
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review

### 2026-09-23 · executor · devin/swe-2 — decisions
- `execution.modelTier` now emits the resolver's tier (escalated on high-risk), not the
  raw contract tier — FR-002 says the emitted pair is "resolved via the v2 table" and
  SPEC §4 says high-risk floors escalate both. `routeSummary.executionContract.modelTier`
  stays the base tier; the repeat-count escalation lane (`escalatedTier`/`tierLane`) is
  untouched and still reads the contract tier.
- `advisoryOnly` = NOT (canBindModel AND canBindEffort) — PLAN §3 "cannot bind a
  model/effort" + SPEC §4 "hosts that cannot bind effort get the advisory text only".
- Route emission calls the resolver without hostCapabilities (the router cannot observe
  host binding) → advisoryOnly is always true on emitted routes; only tier+effort land
  on the route per the task's Interfaces section.
- Mirror resolver derives the base tier from its shipped `contracts` table
  (`buildExecutionContract(mode)?.modelTier`) instead of a second literal tier table —
  one source of tier truth inside the mirror, already locked by the existing sync test.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/core/decisionTableV2.test.js tests/consistency/executionContractSync.test.js tests/index/taskRouting.test.js tests/consistency/templateParity.test.js
  result: 141 pass / 0 fail (45 + 93 + 3; templateParity initially failed on stale gitignored live mirror missing sibling-task files handoff-doc-validator.mjs + review-panel-aggregate.mjs — re-synced .claude/ukit/index/, then green; not a TASK-001 defect)
TEST_PLAN_COVERAGE: all-followed — cases 1–5 in decisionTableV2.test.js (11 tests, real assertions), case 6 parity matrix in executionContractSync.test.js (10 modes × 4 floors × 4 caps); RED_OUTPUT contains real failure log
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/executionContracts.js:117 — if MODEL_TIER_BY_CONTRACT ever gains a tier absent from MODEL_TIER_ORDER, indexOf→-1 makes high-risk resolve to 'lite' (silent downgrade). All current tiers covered; add a guard or co-located comment when the ladder changes.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Same-model review is expected — gateway binds all tiers to devin/swe-2 under the human-approved Model-Tier Guard Override (C46/C49 precedent). Mirror resolver derives base tier from its shipped contracts table instead of a second literal table — semantically equivalent, parity-locked; acceptable deviation from "literal copy". advisoryOnly is intentionally not emitted on routes (router cannot observe host caps) — consistent with task Interfaces.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49 precedent, recorded in PLAN.md)
