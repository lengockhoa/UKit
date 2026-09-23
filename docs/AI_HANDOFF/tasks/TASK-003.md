# TASK-003 — Shadow stage semantics: stamp `riskEscalation.stage`, suppress Stop-gate enforcement under shadow

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004; §7; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make `shadow` a real stage instead of an alias for `canary`/`default`: escalation
still computes and advises under `shadow`, but the fail-closed Stop gate must not
demand `verification-evidence` for an escalation recorded under `shadow`. Without
this, TASK-004's config flip would silently activate enforcement (accidental canary).

## Target Files

- `.claude/ukit/index/route-task.mjs` + `template_project/.claude/ukit/index/route-task.mjs` (byte-identical mirror pair) — `computeRiskEscalation` returns `{ level, sources, stage }` where `stage` is the resolved `resolveRouteStage(config, 'escalation')` value (`shadow`/`canary`/`default`); `off` still returns `null` before this point. `compactRouteSummary` needs no change (spreads `riskEscalation` wholesale — verify by test).
- `.claude/ukit/runtime/execution-ledger.mjs` + `template_project/.claude/ukit/runtime/execution-ledger.mjs` (byte-identical mirror pair) — `requiredEvidence` adds `verification-evidence` iff `routeSummary.riskEscalation?.level === 'high'` AND `routeSummary.riskEscalation?.stage !== 'shadow'`; absent/malformed `stage` enforces (fail-closed backward compat with pre-C48 persisted state).
- `tests/index/routeTaskRiskEscalation.test.js` + `tests/hooks/executionLedgerRiskGate.test.js` — extend with the cases below.

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | shadow stamps the stage | `computeRiskEscalation({routeSummary: highFloorSummary, config: {routing:{escalation:{stage:'shadow'}}}})` → `{level:'high', sources:['risk-floor'], stage:'shadow'}` | routeSummary with `riskFloor.floor==='high-risk'` |
| 2 | happy | shadow suppresses the Stop-gate demand | `evaluateCompletion` on state with `riskEscalation:{level:'high',sources:['risk-floor'],stage:'shadow'}` + write-only ledger → `missingEvidence` does NOT contain `verification-evidence`; `complete:true` | TINY_FIX_STATE fixture (existing) |
| 3 | happy | canary/default enforce | same state with `stage:'canary'` (and `'default'`) → `missingEvidence` contains `verification-evidence`, `continue:true` | same fixture |
| 4 | happy | advisory surface unchanged under shadow | end-to-end `routeTask` with escalation stage `shadow` still emits `escalate=high(risk-floor)` segment and `escalatedTier`/`tierLane` (advisory ≠ enforcement) | tmp fixture project + injected HOME (existing pattern) |
| 5 | edge (backward compat) | pre-C48 persisted state has no `stage` | `riskEscalation:{level:'high',sources:[...]}` (no `stage`) → still demands `verification-evidence` (fail-closed) | same fixture |
| 6 | edge (malformed) | `stage:'loud'` / `stage:42` persisted | treated as enforcing — `verification-evidence` demanded; no throw | same fixture |
| 7 | edge (boundary) | stage `off` mid-run | `computeRiskEscalation` with stage `off` → `null`; persisted field dropped (C47 contract unchanged) | existing test pattern |
| 8 | happy | `stage` survives compaction | `compactRouteSummary({riskEscalation:{level:'high',sources:['risk-floor'],stage:'shadow'}})` → `riskEscalation.stage === 'shadow'` | direct call |

## Test Files

- `tests/index/routeTaskRiskEscalation.test.js` — cases 1, 4, 7, 8 (extend existing file).
- `tests/hooks/executionLedgerRiskGate.test.js` — cases 2, 3, 5, 6 (extend existing file).

## Verification Commands

```bash
yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js
diff .claude/ukit/index/route-task.mjs template_project/.claude/ukit/index/route-task.mjs
diff .claude/ukit/runtime/execution-ledger.mjs template_project/.claude/ukit/runtime/execution-ledger.mjs
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `computeRiskEscalation` returns `stage` on every non-`off` result; `off` → `null` (unchanged).
- [ ] `requiredEvidence` enforces iff `level==='high' && stage!=='shadow'`; absent/malformed `stage` enforces.
- [ ] Both mirror pairs byte-identical (`diff` exits 0).
- [ ] Advisory segments (`escalate=`, `escalatedTier`/`tierLane`) unchanged under shadow.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `resolveRouteStage(config, 'escalation')` → `'off'|'shadow'|'canary'|'default'` (existing export in `route-task.mjs`); `routeSummary.riskEscalation` persisted via `compactRouteSummary` (existing).
- Produces: `routeSummary.riskEscalation.stage: 'shadow'|'canary'|'default'` — read by `requiredEvidence` in `execution-ledger.mjs`; relied on by TASK-004's config flip (shadow must not enforce before the keys roll).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Design choice recorded in SPEC §14: shadow suppresses only state-checked
enforcement (the Stop-gate evidence demand). Advisory text stays identical to
canary/default — suppressing it would make shadow invisible and break the M05.1
ceremony-delta measurement. Fail-closed on absent/malformed `stage` so pre-C48
persisted records keep enforcing until re-stamped.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
