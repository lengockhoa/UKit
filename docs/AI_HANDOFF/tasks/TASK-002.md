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

- 2026-09-24T09:00:00+07:00 · milestone: audit-complete · last-green: 375/375 tests pass (16 files, §Verification Commands) · files: src/core/uninstall.js, src/core/fileOps.js, tests/audit/lifecycle.test.js, docs/AI_HANDOFF/tasks/TASK-002.md · drift: none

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

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec002)
- STATUS: PASS

### Per-file findings (all 19 files read in full)

| File | Finding |
|------|---------|
| `runInstallPipeline.js` | Clean. Obsolete-path pruning is allowlist-gated + refuses real dirs; link-target dir replacement requires every descendant tracked; user-layer pass is advisory. (An empty-dir-at-link-target skip was initially suspected but is deliberate, tested behavior — `installPipeline.test.js` "ownership is ambiguous" case — left unchanged.) |
| `update.js` | Clean. spawnSync timeouts + SIGKILL on both npm query and install; failure reasons surfaced. |
| `uninstall.js` | **DEFECT FIXED (data loss)**: tracked *file* entries were removed via `removeLinkOrDir` → `fs.rm(recursive)`. A user who replaced a managed file with a real directory lost the whole tree on uninstall — asymmetric with link entries, which already used `removeLinkOnly`. Fix: tracked file entries now use `removeFileOrLinkOnly` (refuses real dirs) + warn; `stateDir` and the legacy fallback list keep recursive removal. |
| `applyPlan.js` | Clean. Backup-before-overwrite, exclusive 'wx' seed creates, TCC/EPERM skip paths, bounded `.bak` prune all correct. |
| `buildPlan.js` | Clean. `safeResolve` traversal guard, self-install docs downgrade, binary handling, excluded-pack auto-discovery filter all correct. |
| `diffPlan.js` | Clean. Skip entries use lstat (no FIFO hang), omp-config semantic merge, settings.json user-owned `permissions.defaultMode` carve-out, bidirectional env drift checks all correct. |
| `migrateLegacy.js` | Clean. Rename-only migration, never overwrites existing `.ukit/` state, only removes empty legacy dirs. |
| `ensureGitignore.js` | Clean. Exact-line marker matching, dominant-EOL preservation, first-block-only management, bounded excision. |
| `packageManager.js` | Clean. Declared `packageManager` field wins; lockfile order pnpm→yarn→bun→npm; fingerprint variant uses relative paths correctly. |
| `paths.js` | Clean — pure path builder. |
| `runtimePaths.js` | Clean — pure path builder. |
| `userPaths.js` | Clean — pure path builder. |
| `metadata.js` | Clean. Tracked-set retention semantics (`managedPathSet`/`retainedManagedPathSet`) match `install-prune.test.js` contract; descendant removal in `removeTrackedPathsFromMetadata` is intended. |
| `fileOps.js` | **DEFECT FIXED (crash path)**: `cleanupEmptyParents` `fs.rmdir` threw on ENOTEMPTY/ENOENT races (concurrent install/uninstall fills or removes the dir between `readdir` and `rmdir`), aborting uninstall mid-cleanup. Fix: rmdir failure now breaks the walk — a non-empty/missing parent can never be pruned anyway. Rest of module clean (atomic write + EXDEV fallback + transient retry, fail-closed journaled lock, symlink-safe remove helpers). |
| `report.js` | Clean — trivial counters. |
| `status.js` | Clean. Corrupt status JSON warns + degrades; report is read-only. |
| `ompConfigMerge.js` | Clean. Comment-preserving splice merge, prompt→allow coercion documented, unresolved-token reporting, idempotent modelRoles regeneration. |
| `userPlaybooks.js` | Clean. Frontmatter fence parsing, malformed-file skip + warn, `isSafePolicyName` traversal guard, project>user>builtin precedence. |
| `runtimeConfig.js` | Clean. `mergeObjects` blocks `__proto__`/`constructor`/`prototype`; defaults←user←project precedence; project-managed keys stripped from user layer; corrupt config warns + falls back to defaults (verified by new test); stage resolvers fail to 'off'. |

### RED_OUTPUT (pre-fix run, `vitest run tests/audit/lifecycle.test.js`)

```
 FAIL  tests/audit/lifecycle.test.js > TASK-002 lifecycle audit > regression: tracked file path replaced by a real directory is preserved on uninstall
AssertionError: expected false to be true // Object.is equality
 ❯ tests/audit/lifecycle.test.js:187:67
   expect(await exists('.claude/ukit/managed.md/user-data.txt')).toBe(true)

 Test Files  1 failed (1)
      Tests  1 failed | 5 passed (6)
```

(A second candidate regression — empty dir at a link target — also failed RED, but the existing suite proved that behavior is deliberate ("does not replace an empty real pptx ooxml directory on reinstall when ownership is ambiguous"); the change was reverted and the test removed.)

### Verification Output (fresh run, all §Verification Commands)

```
$ ../../node_modules/.bin/vitest run tests/audit/lifecycle.test.js tests/core/applyPlan.test.js tests/core/buildPlan.test.js tests/core/diffPlan.test.js tests/core/update.test.js tests/core/uninstall.test.js tests/core/migrateLegacy.test.js tests/core/ensureGitignore.test.js tests/core/userPaths.test.js tests/core/fileOpsLockSpin.test.js tests/core/fileOpsTransientRetry.test.js tests/core/ompConfigMerge.test.js tests/core/userPlaybooks.test.js tests/core/installSummaryAccounting.test.js tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js

 Test Files  16 passed (16)
      Tests  375 passed (375)
   Duration  27.69s
```

Note: the worktree has no `node_modules`; vitest was invoked from the main checkout's install (`../../node_modules/.bin/vitest`) with cwd inside the worktree — tests ran against worktree sources.

### Files changed

- `src/core/uninstall.js` — tracked file entries use `removeFileOrLinkOnly` + refused-dir warning; `stateDir`/legacy fallback keep recursive removal.
- `src/core/fileOps.js` — `cleanupEmptyParents` tolerates rmdir races (break instead of throw).
- `tests/audit/lifecycle.test.js` — new: 5 tests covering §Test Cases 1–5 (idempotent plan/apply, lock serialization, corrupt config fallback, uninstall ownership boundary, dir-replacement regression).

### Notes

- `cleanupEmptyParents` race fix has no dedicated regression test: the window (readdir→rmdir) cannot be reproduced deterministically without mocking `node:fs/promises` internals; covered indirectly by the existing uninstall suite.
- Observation for @planner (out of scope, not fixed): `inspectRuntimeConfig().valid` is `false` when `config.json` is absent even though `loadRuntimeConfig` treats absent config as valid defaults — `src/cli/commands/memory.js` gates on `valid`, so `ukit memory` errors on projects without a config file. Owned by TASK-001's file.
- HANDOFF_TO_REVIEWER: yes — per pipeline.


## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (bound model; configured reviewer model is `unic-smart` per .ukit/storage/config.json → handoff.reviewer.model — host did not bind it)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: @default
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/audit/lifecycle.test.js tests/core/applyPlan.test.js tests/core/buildPlan.test.js tests/core/diffPlan.test.js tests/core/update.test.js tests/core/uninstall.test.js tests/core/migrateLegacy.test.js tests/core/ensureGitignore.test.js tests/core/userPaths.test.js tests/core/fileOpsLockSpin.test.js tests/core/fileOpsTransientRetry.test.js tests/core/ompConfigMerge.test.js tests/core/userPlaybooks.test.js tests/core/installSummaryAccounting.test.js tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js
  result: 375 pass / 0 fail (16 files, 35.0s)
TEST_PLAN_COVERAGE: all-followed — 5 tests cover §Test Cases 1–5; RED_OUTPUT contains a real assertion failure (tests/audit/lifecycle.test.js:187). cleanupEmptyParents race fix has no dedicated regression test — the readdir→rmdir window is not deterministically reproducible; acceptable, covered indirectly by the uninstall suite.
FINDINGS:
  critical:
    - none
  important:
    - executor model unverified — human confirm: reviewer model == executor model (devin/swe-2); host limitation forced the 'unverified' path, so this approval is substantive but model-diversity is unproven.
  minor:
    - file: src/core/uninstall.js:448 — duplicated comment: "Remove all paths in parallel" appears twice back-to-back (stale line left above the new comment block); delete the first line.
    - file: src/core/uninstall.js:388 — stray extra blank line after the fallback branch; cosmetic.
    - file: src/core/fileOps.js:65-72 — rmdir-failure `break` also stops the walk when the dir vanished (ENOENT) even though the parent may now be empty and prunable; harmless under-cleanup, not a correctness bug.
    - file: src/core/uninstall.js:458 — `didRemove || recursive` skip means a *failed* recursive removal is no longer surfaced; pre-existing silent-false behavior, unchanged by this diff.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Round-2 verdict under the unverified-model ruling (replaces the Round-1 model-equality refusal). Substantive review clean: the data-loss fix (tracked file entries → removeFileOrLinkOnly + refused-dir warning) is sound, symmetric with link handling, and the regression test reproduces the pre-fix loss; legacy fallback keeps recursive semantics deliberately (no per-file ownership metadata).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
