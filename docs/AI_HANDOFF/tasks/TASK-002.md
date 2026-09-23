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
