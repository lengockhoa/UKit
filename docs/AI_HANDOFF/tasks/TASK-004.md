# TASK-004 — Monotonic escalation lite (M01.4')

- Status: `ready`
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
