# TASK-045 — Uninstall backup + preserve (Phase 8)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-045 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §15, §17 Phase 8

## Goal

Implement the uninstall preservation contract: `PROJECT_IMPORTANT.md` is never in `ALLOWED_UNINSTALL_PREFIXES`, never deleted/renamed/chmodded/rewritten/tracked/followed; before any destructive step a regular source gets a byte-identical raw-bytes backup beside it at project root — `PROJECT_IMPORTANT.md.ukit-backup`, then `.ukit-backup.1`, `.2`, … via bounded exclusive-create collision walk (equal-bytes existing backup is reused, different-bytes/non-regular tries next suffix, nothing is ever overwritten, bounded limit fails safe). Backup failure on a regular source ABORTS uninstall before managed deletion. Symlink/non-regular source is not followed — preserved in place + warning. Dry run creates nothing and reports `wouldBackup`/`preservedPaths`/collision-resolved candidate.

## Target Files

- `src/core/uninstall.js` — backup-before-delete preflight + preserve + dry-run shape.
- `src/cli/commands/uninstall.js` — report `[UKit] Preserved PROJECT_IMPORTANT.md.` / `[UKit] Backup: <name>` lines + dry-run output.
- `tests/core/uninstall.test.js` — extend.
- `tests/cli/uninstall.test.js` — extend.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | regular source → root backup, source preserved | `PROJECT_IMPORTANT.md.ukit-backup` created byte-identical, mode preserved where supported; source untouched; managed paths removed | installed tmp project |
| 2 | regression | tracked + old-metadata + forged metadata preserve source | source survives tracked uninstall, legacy-metadata fallback uninstall, and a forged `install.json` claiming ownership — it is never deletable | metadata variants |
| 3 | edge (collision) | backup collision walk | equal-bytes existing backup → reused, no new file; different-bytes `.ukit-backup` → `.ukit-backup.1` created; existing paths never overwritten; bounded limit fails safely | pre-planted backup files |
| 4 | edge (symlink) | no symlink following anywhere | source symlink → not followed/copied, preserved in place, warning reported; symlink at backup candidate → next suffix tried | tmpdir symlinks |
| 5 | edge (failure ordering) | backup failure aborts before deletion | forced copy failure on regular source → uninstall aborts, managed paths intact, source intact, partial backup cleaned, error carries no source content | injected fs failure |
| 6 | edge (dry-run) | dry run mutates nothing | returns `wouldBackup`, collision-resolved `backupPaths` candidate, `preservedPaths`, `backupWarnings`, `skippedSymlinkParents`; zero filesystem writes; symlink refusal still reported | dry-run invocation |
| 7 | edge (destination) | backups survive state-dir deletion | backup never under `.claude/`/`.ukit/`/`.codex/`/`.omp/`; remains after UKit-owned dirs removed | full uninstall |
| 8 | regression | existing uninstall suites green | no behavior change for managed paths | current suites |

## Test Files

- `tests/core/uninstall.test.js`
- `tests/cli/uninstall.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/uninstall.test.js tests/cli/uninstall.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Result shape includes `{ removed, attempted, wasInstalled, wouldRemove, wouldBackup, backupPaths, preservedPaths, backupWarnings, skippedSymlinkParents }`.
- [ ] CLI prints `[UKit] Preserved PROJECT_IMPORTANT.md.` and `[UKit] Backup: PROJECT_IMPORTANT.md.ukit-backup[.N]`.
- [ ] Backup is raw-byte copy (no decode), created before any destructive step; original remains after every failure path.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-040 (fileOps exclusive-create/raw-copy helpers + skip-entry semantics)

## Interfaces

- Consumes: exclusive-create + raw-copy helpers from `src/core/fileOps.js` (TASK-040); `PROJECT_IMPORTANT_FILENAME` constant (TASK-037, or literal pending it).
- Produces: uninstall result shape fields `wouldBackup`/`backupPaths`/`preservedPaths`/`backupWarnings`/`skippedSymlinkParents` consumed by `src/cli/commands/uninstall.js` output.

---

## Discussion

(chưa có comment)

---
