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

(planner note: executor appends milestone entries here per the milestone protocol)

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
