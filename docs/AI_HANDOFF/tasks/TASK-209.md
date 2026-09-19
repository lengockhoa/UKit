# TASK-209 — Doc contract validator (DOC-203)

- Status: `pending_review`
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

- 2026-09-19T00:43+07:00 · milestone: GREEN — all task tests pass · last-green: docContracts.test.js 9/9, contextDocsParity.test.js 19/19, docRegistry.test.js 14/14 · files: src/core/docContracts.js, tests/consistency/docContracts.test.js, tests/consistency/helpers/semanticParity.js, tests/consistency/contextDocsParity.test.js, tests/consistency/docRegistry.test.js, docs/AI_HANDOFF/tasks/_TEMPLATE.md, templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md · drift: none
- 2026-09-19T00:45+07:00 · milestone: verify — full consistency suite green · last-green: tests/consistency/ 411/411 · files: same as above · drift: none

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

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution in worktree `.worktrees/task-209`)
- RED_OUTPUT: first run of the TDD suite failed as designed —
  `Failed to load url ../../src/core/docContracts.js ... Does the file exist?` and
  `AssertionError: expected undefined to deeply equal [ 'templates/GONE.md' ]`
  (missingTargets absent from ruleCoverageReport) — 4 failed / 15 passed.

### What was implemented

- `src/core/docContracts.js` (NEW): `runDocContractChecks({ rootDir, scope='repo' })` →
  `{ checks, summary }`; never throws. Rule ids: `links`, `stale-version`,
  `render-vars`, `commands`, `budgets`, `registry`, `templates`. Registry schema
  enums mirrored from docRegistry.test.js (no import). Severity per SPEC §14:
  error-budgets/broken links/stale literals/unresolved vars = `error`;
  warning-budgets surface as advisory (`passed:true`, severity `warning`, detail
  populated). Missing `manifests/documentation.yaml` → registry-dependent checks
  `skipped:true`, no throw.
- `tests/consistency/helpers/semanticParity.js`: `ruleCoverageReport` now returns
  `{ missing, duplicate, missingTargets }`; absent `marker_in` targets land in
  `missingTargets` (fail-closed), existing callers keep `{missing, duplicate}`.
- `tests/consistency/contextDocsParity.test.js`: asserts `missingTargets` empty on
  real render + two synthetic fail-closed unit cases.
- `tests/consistency/docRegistry.test.js`: `context_layers` schema validation
  (tolerant when absent; validates ≤5 paths/layer + registry coverage when present);
  `skipItems.length` now read from manifest (`> 0`) instead of hardcoded 14.
- Both `_TEMPLATE.md` copies: footer comment gains required Executor Report header
  contract (`EXECUTOR_TOOL`/`EXECUTOR_MODEL`/`EXECUTOR_SUBAGENT`/`RED_OUTPUT`); files
  byte-identical.

### Verification output

```
vitest run tests/consistency/docContracts.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docRegistry.test.js
  ✓ contextDocsParity.test.js (19 tests)
  ✓ docRegistry.test.js (14 tests)
  ✓ docContracts.test.js (9 tests)
  Test Files 3 passed (3) — Tests 42 passed (42)

node -e "import('./src/core/docContracts.js').then(m=>m.runDocContractChecks({rootDir:process.cwd()})).then(r=>console.log(r.summary))"
  { errors: 0, warnings: 0, passed: 7, skipped: 0 }

Regression: vitest run tests/consistency/ → 27 files, 411 tests, all passed.
```

### Files changed

- `src/core/docContracts.js` (new)
- `tests/consistency/docContracts.test.js` (new)
- `tests/consistency/helpers/semanticParity.js`
- `tests/consistency/contextDocsParity.test.js`
- `tests/consistency/docRegistry.test.js`
- `docs/AI_HANDOFF/tasks/_TEMPLATE.md`
- `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md`

### Deviations / notes for reviewer

- Stale-version allowlist grew by 3 justified entries (`CLAUDE.md`, `AGENTS.md` —
  interpolated `{{runtime.nodeVersion}}` environment fact; `docs/WORKLOG_ARCHIVE.md`
  — immutable historical prose), mirroring the staleVersionProse allowlist rule.
- `render-vars` scope = repo outputs (CLAUDE.md/AGENTS.md) + `.md` files in derived
  dirs; `templates/` generated outputs legitimately keep `{{var}}`.
- `links` tolerates root-relative links and `templates/`-mirrored runtime paths;
  placeholder targets without path separator or extension are skipped.
- Budget violations with `enforcement: warning` report `passed: true` + detail
  (advisory per SPEC §14), so `summary.errors` only counts hard failures.
- Gitignored runtime artifacts (CLAUDE.md, AGENTS.md, `.claude/`, `.omp/`, `.ukit/`,
  `.codex/`, `docs/WORKLOG_ARCHIVE.md`) were materialised in the worktree via
  `yarn docs:render` + copies from the main repo — required so registry existence
  checks see a real repo.

## Reviewer Verdict

- REVIEWER_MODEL: kimi-k2.5 (Moonshot AI) — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 879dc94

### Verification (fresh re-runs on main)

- `vitest run tests/consistency/docContracts.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docRegistry.test.js` → 42/42 PASS.
- `node -e "import('./src/core/docContracts.js')...runDocContractChecks({rootDir:process.cwd()})"` equivalent exercised via `ukit doctor --docs` live run → `summary: 7 passed, 0 errors, 0 warnings, 0 skipped`; warning-enforcement budget (core.md 211>160) correctly advisory-only (deferred to DOC-305 per PLAN).
- `runDocContractChecks` implements all 7 FR-005 rule ids (links, stale-version, render-vars, commands, budgets, registry, templates); signature `{checks, summary:{errors,warnings,passed,skipped}}` matches SPEC §8 exactly; never-throws contract covered by fixture tests (missing manifest → skipped, no throw).
- Imports restricted to `yaml` (already a runtime dep, ^2.9.0) + node stdlib — zero new deps.
- `ruleCoverageReport` returns `{missing, duplicate, missingTargets}`; back-compat confirmed (existing callers green); both `_TEMPLATE.md` copies declare the 4-field header and are byte-identical.

### Findings

- Fail-closed `missingTargets` correctly lands absent `marker_in` targets (synthetic cases in contextDocsParity cover both directions).
- Stale-version allowlist +3 entries (`CLAUDE.md`, `AGENTS.md`, `docs/WORKLOG_ARCHIVE.md`) is a documented, reasonable deviation — env-interpolated/immutable files, consistent with staleVersionProse precedent.
- Enum mirroring (no import from test file) avoids test→src cycle as specified in Interfaces. Clean implementation.
