# TASK-009 — Audit: diagnostics/render/skill/learning/stack/context/bug/manifest

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,f), FR-003; §6 row TASK-009
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the remaining small `src/` modules — `src/diagnostics/{classifyHang,
failurePatterns,feedbackEvents,laneStats,ledgerFiles,routeOutcomes,skillAccuracy}.js`,
`src/render/{buildVariables,instructionRenderer,renderTemplate}.js`,
`src/skill/auditSkill.js`, `src/learning/{patternProposals,tuning}.js`,
`src/stack/detectStack.js`, `src/context/{detectProjectContext,detectProviders}.js`,
`src/bug/triageBug.js`, `src/manifest/{loadManifest,selectItems,validateManifest}.js`
(20 files) — for misclassification, render-variable drift, manifest load/validate
errors, hang-classifier false positives, and dead code; fix real defects with
regression tests.

## Target Files

- `src/diagnostics/*.js`, `src/render/*.js`, `src/skill/*.js`, `src/learning/*.js`, `src/stack/*.js`, `src/context/*.js`, `src/bug/*.js`, `src/manifest/*.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `renderTemplate`/`instructionRenderer` renders a template with all declared variables substituted — no `{{unresolved}}` placeholders leak | output contains no `{{` tokens | template + full variable set |
| 2 | edge (malformed input) | `detectProjectContext`/`detectStack` on a project with corrupt `package.json` → degrades to unknown/defaults (precedent: HEAD fix), no throw | degraded result, no exception | temp project, `package.json` = `{bad` |
| 3 | edge (boundary) | `classifyHang` on an empty/normal log → no false hang classification; on a log exceeding the threshold → hang classified | correct verdict both sides of threshold | log fixtures below/above threshold |
| 4 | edge (malformed input) | `loadManifest`/`validateManifest` on a malformed or missing-field manifest YAML → validation error naming the problem, not a crash or silent accept | named validation failure | manifest missing required key |
| 5 | edge (dead code) | every `src/diagnostics` export is reachable from `ukit doctor`/`metrics` or a script — orphan exports flagged | reachability check passes or finding recorded | import graph walk |
| 6 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/diagnosticsRender.test.js` — new file for cases 1–6.
- Existing coverage: `tests/render/renderTemplate.test.js`, `tests/stack/detectStack.test.js`, `tests/context/{detectProjectContext,detectProviders}.test.js`, `tests/scripts/decisionCoverage.test.js`, `tests/manifest/{validateManifest,userManifest,adapterSync}.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/diagnosticsRender.test.js tests/render/renderTemplate.test.js tests/stack/detectStack.test.js tests/context/detectProjectContext.test.js tests/context/detectProviders.test.js tests/scripts/decisionCoverage.test.js tests/manifest/validateManifest.test.js tests/manifest/userManifest.test.js tests/manifest/adapterSync.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `renderTemplate`/`buildVariables` consumed by `scripts/docs/render-instructions.mjs` (TASK-010 owns that script — read-only consumption); `detectProjectContext`/`detectProviders` consumed by router + hooks; `loadManifest`/`selectItems`/`validateManifest` consumed by the install pipeline (TASK-002 scope — read-only consumption there).

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Grab-bag task — 8 small modules (20 files). `src/manifest/*` folded in per plan-review
R1 (was uncovered). `detectProjectContext.js` also exists in the installed mirror
`.claude/ukit/index/` but NOT in `template_project/.claude/ukit/index/` (drift
candidate — coordinate with TASK-012 via Discussion; do not edit mirror files here).
`docs:render:check` is the drift gate for render output.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
