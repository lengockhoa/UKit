# TASK-003 — Fast Path enforcement (M01.3')

- Status: `ready`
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
