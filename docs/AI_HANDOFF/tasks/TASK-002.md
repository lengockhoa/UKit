# TASK-002 — Audit: core lifecycle (install/update/uninstall/plan/paths/config)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003; §6 row TASK-002
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the install/update/uninstall lifecycle core — `runInstallPipeline`, `update`,
`uninstall`, `applyPlan`, `buildPlan`, `diffPlan`, `migrateLegacy`, `ensureGitignore`,
`packageManager`, `paths`, `runtimePaths`, `userPaths`, `metadata`, `fileOps`,
`report`, `status`, `ompConfigMerge`, `userPlaybooks`, `runtimeConfig` (19 files,
~9k lines) — for data-loss paths, non-atomic writes, lock races, wrong merge/precedence
logic, and error swallowing; fix real defects with regression tests.

## Target Files

- `src/core/{runInstallPipeline,update,uninstall,applyPlan,buildPlan,diffPlan,migrateLegacy,ensureGitignore,packageManager,paths,runtimePaths,userPaths,metadata,fileOps,report,status,ompConfigMerge,userPlaybooks,runtimeConfig}.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `buildPlan`/`applyPlan` on a fresh temp project produces the documented file set and is idempotent on second run | second apply = no diffs, no duplicate writes | temp dir + `template_project/` |
| 2 | edge (concurrency) | two concurrent `fileOps` writes to the same state file → serialized via lock; final file is valid JSON, no torn write | file parses; both writers complete or one defers per lock contract | 2 parallel writers, same target |
| 3 | edge (malformed input) | `loadRuntimeConfig` with corrupt project `.ukit/storage/config.json` → warns + falls back to defaults, does not throw | defaults returned, warning emitted | config.json = `{broken` |
| 4 | edge (data-loss boundary) | `uninstall` removes only UKit-owned files; user-created files inside `.claude/` survive | user file still exists post-uninstall | temp project with extra user file |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/lifecycle.test.js` — new file for cases 2–5.
- Existing coverage: `tests/core/{applyPlan,buildPlan,diffPlan,update,uninstall,migrateLegacy,ensureGitignore,userPaths,fileOpsLockSpin,fileOpsTransientRetry,ompConfigMerge,userPlaybooks,installSummaryAccounting,userLayerInstall}.test.js`, `tests/integration/installPipeline.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/lifecycle.test.js tests/core/applyPlan.test.js tests/core/buildPlan.test.js tests/core/diffPlan.test.js tests/core/update.test.js tests/core/uninstall.test.js tests/core/migrateLegacy.test.js tests/core/ensureGitignore.test.js tests/core/userPaths.test.js tests/core/fileOpsLockSpin.test.js tests/core/fileOpsTransientRetry.test.js tests/core/ompConfigMerge.test.js tests/core/userPlaybooks.test.js tests/core/installSummaryAccounting.test.js tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js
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
- Produces: `runInstallPipeline`, `buildPlan`/`applyPlan`/`diffPlan`, `loadRuntimeConfig`, `buildPathConfig` signatures consumed by `src/cli/commands/{install,update,uninstall,status}.js` — must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Highest data-loss risk in the repo lives here (uninstall pruning, applyPlan overwrites,
backup prune). `fileOps` already has transient-retry + lock-spin tests — extend, don't
duplicate. `runtimeConfig` deep-merge precedence (defaults←user←project) is a
correctness-critical invariant — verify no key silently drops.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
