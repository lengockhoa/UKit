# TASK-209 — Doc contract validator (DOC-203)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-005, FR-006, FR-013, §8 (API)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship `src/core/docContracts.js` — `runDocContractChecks()` covering links / stale versions / unresolved render vars / command targets / registry budgets / registry schema / Executor-Report template header — plus fail-closed `ruleCoverageReport` and `context_layers` schema validation in `docRegistry.test.js`.

## Target Files

- `src/core/docContracts.js` — NEW (yaml + node stdlib only; never throws; SPEC §8 signature)
- `tests/consistency/docContracts.test.js` — NEW
- `tests/consistency/helpers/semanticParity.js` — `ruleCoverageReport` adds `missingTargets` (fail-closed on absent rendered targets)
- `tests/consistency/contextDocsParity.test.js` — assert `missingTargets` empty
- `tests/consistency/docRegistry.test.js` — add `context_layers` schema validation (tolerant when block absent — TASK-207 adds it in wave 1); keep `skipItems.length` flexible (read from registry, not hardcoded 14, OR update constant per consolidation)
- `docs/AI_HANDOFF/tasks/_TEMPLATE.md` + `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md` — footer comment gains explicit required Executor Report header contract (FR-013): `- EXECUTOR_TOOL: … / EXECUTOR_MODEL: … / EXECUTOR_SUBAGENT: … / RED_OUTPUT: …`

## Progress

<!-- append milestone entries per handoff.milestoneIntervalMin -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `runDocContractChecks({rootDir: repo})` | `summary.errors === 0`; every check `passed` or `skipped:false` | real repo |
| 2 | edge (broken link) | fixture doc linking to `docs/NOPE.md` | `links` check fails, severity `error`, detail names file:line | tmp fixture root |
| 3 | edge (missing manifest) | rootDir without `manifests/documentation.yaml` | `registry`+`budgets` checks `skipped`, no throw | empty tmp dir |
| 4 | edge (budget) | registry error-budget file over max_lines | `budgets` check fails severity `error` | fixture registry + file |
| 5 | edge (fail-closed) | `ruleCoverageReport` with a `marker_in` target absent from contents map | `missingTargets` includes that target; `missing`/`duplicate` unchanged shape | synthetic rules + Map |
| 6 | unit | TEMPLATE header contract | `templates` check finds EXECUTOR_TOOL/MODEL/SUBAGENT/RED_OUTPUT in both `_TEMPLATE.md` copies | real repo |
| 7 | regression | `contextDocsParity` still passes on real repo | zero missing/duplicate/missingTargets | rendered instructions |

## Test Files

- `tests/consistency/docContracts.test.js` — cases 1-4, 6
- `tests/consistency/contextDocsParity.test.js` — cases 5, 7

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/consistency/docContracts.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docRegistry.test.js
node -e "import('./src/core/docContracts.js').then(m=>m.runDocContractChecks({rootDir:process.cwd()})).then(r=>console.log(r.summary))"
```

## Acceptance Criteria

- [ ] `runDocContractChecks` implements all 7 rule ids from SPEC FR-005.
- [ ] `ruleCoverageReport` returns `missingTargets`; existing callers unbroken.
- [ ] `context_layers` schema validator in docRegistry.test.js tolerates absent block (validated when present).
- [ ] Both `_TEMPLATE.md` copies declare the 4-field Executor Report header.
- [ ] All §Test Cases PASS; no regression in `tests/consistency/`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 0. TASK-210 (wave 2) consumes `runDocContractChecks`.

## Interfaces

- Consumes: registry schema enums from `tests/consistency/docRegistry.test.js` (CLASSES/OWNERS/etc. — mirror them, no import cycle).
- Produces: `export async function runDocContractChecks({ rootDir, scope='repo' }) → Promise<{ checks: CheckResult[], summary: { errors, warnings, passed, skipped } }>` where `CheckResult = { id, label, severity:'error'|'warning', passed:boolean, detail?, remedy? }` — exact contract TASK-210 builds `doctor --docs` on. `ruleCoverageReport(rules, contentsByTarget) → { missing, duplicate, missingTargets }`.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
