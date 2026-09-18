# TASK-040 — Seed-once install semantics (Phase 3)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-040 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §2, §17 Phase 3

## Goal

Deliver the seed-once ownership contract: `templates/PROJECT_IMPORTANT.md` seed template (UTF-8 no-BOM, LF, exact spec §2.2 bytes) + this task's share of `manifests/platform.full.yaml` (seed item `project-important` after `docs-project` with `mergeStrategy: skip`; plus `hook-sensitive-data-guard.requires` updated to `[ukit-runtime-scripts]` — forward-declared here because TASK-039 will make the guard consume `sensitive-value-scanner.mjs`, and keeping all manifest edits in this task avoids two wave-4 tasks sharing the file) + race-safe apply: exclusive-create (`'wx'`) for `create` entries with `mergeStrategy: skip`, and `diffPlan` must not treat an unreadable/non-regular existing skip target as missing. The `hook-project-important` manifest item and its template ship in TASK-041 (same wave as the runtime module it wraps).

## Target Files

- `templates/PROJECT_IMPORTANT.md` — new seed template, exact spec §2.2 content.
- `manifests/platform.full.yaml` — seed item `project-important`; `hook-sensitive-data-guard.requires: [ukit-runtime-scripts]`.
- `tests/manifest/validateManifest.test.js` — extend if needed for new items.
- `tests/manifest/settingsHookCoverage.test.js` — extend: `hook-project-important` sourceTemplate resolves + settings `requires` dependency.
- `tests/manifest/selectItems.test.js` — extend if needed for new items.
- `src/core/diffPlan.js` — non-regular/unreadable existing path is NOT classified as missing.
- `src/core/applyPlan.js` — exclusive-create for skip entries; EEXIST → skipped create (no rewrite/chmod/ownership write); no atomic-rename-that-overwrites for these creates.
- `src/core/fileOps.js` — safe exclusive-write + raw-byte copy helpers if not already present.
- `tests/core/diffPlan.test.js` — extend.
- `tests/core/applyPlan.test.js` — extend.
- `tests/integration/installPipeline.test.js` — extend.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | fresh install creates seed | `PROJECT_IMPORTANT.md` exists with exact template bytes after install; absent from `install.json.files` | empty tmp project |
| 2 | happy | delete → reinstall reseeds | owner-deleted file is recreated on next install | seeded project, file removed |
| 3 | edge (byte-fidelity) | existing modified bytes/mode unchanged | pre-seeded file with edits, BOM+CRLF, no trailing newline, custom mode → byte-identical + identical `stat.mode` after reinstall | owner-modified fixture |
| 4 | edge (file type) | symlink/broken symlink/directory untouched | existing symlink (valid or broken) or directory at path → not replaced, not followed, install continues | tmpdir link/dir |
| 5 | edge (race) | EEXIST between diff and apply | create target appearing post-diff → skipped create, no rewrite/chmod/metadata, install succeeds | injected pre-apply file creation |
| 6 | edge (classification) | unreadable/non-regular ≠ missing | diffPlan on EACCES file or FIFO at target → not a `create` plan entry | chmod-0 file; FIFO where supported |
| 7 | edge (dry-run) | dry run creates nothing | diff/plan only; zero filesystem writes for this item | dry-run invocation |
| 8 | edge (manifest integrity) | manifest items resolve in-wave | `project-important` `sourceTemplate` resolves to an existing template file; `hook-sensitive-data-guard.requires` lists `ukit-runtime-scripts` | `tests/manifest/` suites |
| 9 | regression | existing diff/apply/manifest suites green | no behavior change for non-skip entries and normal creates | current suites |

## Test Files

- `tests/core/diffPlan.test.js`
- `tests/core/applyPlan.test.js`
- `tests/integration/installPipeline.test.js`
- `tests/manifest/validateManifest.test.js`
- `tests/manifest/settingsHookCoverage.test.js`
- `tests/manifest/selectItems.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/diffPlan.test.js tests/core/applyPlan.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js tests/manifest/settingsHookCoverage.test.js tests/manifest/selectItems.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Existing file buffer before/after install is byte-identical; stat mode identical; BOM/CRLF/trailing-newline/mode preserved; no format/merge/append/prepend/chmod.
- [ ] File not in `install.json.files`, not tracked for deletion, not used as "UKit installed" signal.
- [ ] Manifest items exactly per spec §2.2 (id `project-important`, `mergeStrategy: skip`, `packs: core`); `hook-sensitive-data-guard.requires` = `[ukit-runtime-scripts]` (fail-closed ordering posture preserved — the hook is fail-closed, its scanner dependency must install first).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces:
  - `fileOps` exclusive-create + raw-copy helpers used by `applyPlan.js` (and later by TASK-045's backup path).
  - Manifest item `project-important` (seed) + `hook-sensitive-data-guard.requires: [ukit-runtime-scripts]` consumed by TASK-039.
  - (The `hook-project-important` item + hook template are produced by TASK-041.)

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-5-20250929
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (before implementation — `yarn vitest run tests/core/diffPlan.test.js tests/core/applyPlan.test.js tests/manifest/validateManifest.test.js tests/manifest/settingsHookCoverage.test.js tests/manifest/selectItems.test.js`):

```
 FAIL  tests/core/diffPlan.test.js > diffInstallPlan > skip strategy — non-regular/unreadable existing target is not missing (TASK-040) > marks skip when the target is a directory
AssertionError: expected 'create' to be 'skip'
 FAIL  tests/core/diffPlan.test.js > ... > marks skip when the target is a broken symlink
AssertionError: expected 'create' to be 'skip'
 FAIL  tests/core/diffPlan.test.js > ... > marks skip when the target is an unreadable regular file
AssertionError: expected 'create' to be 'skip'
 FAIL  tests/core/diffPlan.test.js > ... > marks skip when the target is a FIFO
Error: Test timed out in 5000ms.   (readFile on a FIFO blocked — the exact bug fixed)
 FAIL  tests/core/applyPlan.test.js > ... > race: target appearing post-diff is skipped — no rewrite, no chmod, no tracked write
 FAIL  tests/core/applyPlan.test.js > ... > race: symlink appearing post-diff is not replaced
 FAIL  tests/core/applyPlan.test.js > ... > race: directory appearing post-diff is not replaced and install continues
 FAIL  tests/manifest/selectItems.test.js > project-important seed item > is selected for core-only packs
AssertionError: expected [ 'docs-project', …(103) ] to include 'project-important'
 FAIL  tests/manifest/settingsHookCoverage.test.js > project-important seed item resolves its sourceTemplate
AssertionError: expected undefined to be defined
 FAIL  tests/manifest/settingsHookCoverage.test.js > hook-sensitive-data-guard requires ukit-runtime-scripts
AssertionError: expected [] to include 'ukit-runtime-scripts'
 FAIL  tests/manifest/validateManifest.test.js > project-important item matches spec §2.2 and the manifest still validates
AssertionError: expected undefined to be defined
 Test Files  5 failed (5) — Tests 11 failed | 83 passed (94)
```

Integration RED (`yarn vitest run tests/integration/installPipeline.test.js -t "TASK-040"`):

```
 FAIL  fresh install creates the seed with exact template bytes, untracked in install.json
Error: ENOENT: no such file or directory, open '.../templates/PROJECT_IMPORTANT.md'
 FAIL  owner-deleted file is reseeded on the next install         (ENOENT lstat PROJECT_IMPORTANT.md)
 FAIL  symlink at the seed path is not replaced or followed       (ENOENT lstat PROJECT_IMPORTANT.md)
 FAIL  broken symlink at the seed path is not replaced            (ENOENT lstat PROJECT_IMPORTANT.md)
 FAIL  directory at the seed path is not replaced and install continues (ENOENT lstat)
 Tests  5 failed | 3 passed | 130 skipped (138)
```

Verification Output (`yarn vitest run tests/core/diffPlan.test.js tests/core/applyPlan.test.js tests/integration/installPipeline.test.js tests/manifest/validateManifest.test.js tests/manifest/settingsHookCoverage.test.js tests/manifest/selectItems.test.js`):

```
 ✓ tests/core/diffPlan.test.js (24 tests)
 ✓ tests/core/applyPlan.test.js (11 tests)
 ✓ tests/integration/installPipeline.test.js (138 tests) 22214ms
 ✓ tests/manifest/validateManifest.test.js (30 tests)
 ✓ tests/manifest/settingsHookCoverage.test.js (6 tests)
 ✓ tests/manifest/selectItems.test.js (23 tests)
 Test Files  6 passed (6)
      Tests  232 passed (232)
 Duration  22.71s
 Done in 23.01s.
```

Template byte check: `templates/PROJECT_IMPORTANT.md` is ASCII (UTF-8 no-BOM), LF-only (0 CR), ends `-->\n`.

Changes:

- `templates/PROJECT_IMPORTANT.md` — new seed template, exact spec §2.2 bytes.
- `manifests/platform.full.yaml` — new `project-important` item (config, `mergeStrategy: skip`, packs `[core]`, placed after `docs-project`); `hook-sensitive-data-guard.requires: [ukit-runtime-scripts]` (forward-declared for TASK-039's shared scanner).
- `src/core/fileOps.js` — new `writeFileExclusive` ('wx' flag) and `copyFileRawExclusive` (COPYFILE_EXCL, raw bytes).
- `src/core/diffPlan.js` — `mergeStrategy: skip` entries now resolve existence via `lstat`: any existing path (directory, valid/broken symlink, FIFO, unreadable file) → `skip`, never `create`; only a readable regular file can yield `unchanged`/`create`-vs-`skip` by content.
- `src/core/applyPlan.js` — `create` + `mergeStrategy: skip` uses `writeFileExclusive`; EEXIST → skipped create (no rewrite/chmod/tracked write), install continues. No temp+rename for these creates.
- `install.json.files` already excluded `skip` items via `buildTrackedManagedRelativePathSet` — verified by the new untracked-in-install.json test; no code change needed there.
- Tests extended in all six listed test files (9 spec test cases covered; race case exercised at applyPlan level and via integration fixtures).

Status: PASS
Note: `hook-project-important` manifest item and its template intentionally deferred to TASK-041 per task goal; `claude-settings-json.requires` left unchanged for the same reason.

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: bao-opus (handoff reviewer lane, unic-smart tier)
EXECUTOR_MODEL: claude-sonnet-4-5-20250929
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: src/core/diffPlan.js:154 — `!stat.isSymbolicLink()` is redundant after lstat `isFile()` (harmless defensive check); `copyFileRawExclusive` is forward-declared for TASK-045 per §Interfaces, not yet consumed.
NEXT_STATUS_FOR_INDEX: approved
