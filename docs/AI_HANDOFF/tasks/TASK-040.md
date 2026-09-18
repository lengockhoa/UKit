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
