# TASK-010 — metadata: serialize install.json read-modify-write (C79-12)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-012
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`writeInstallMetadata` and `removeTrackedPathsFromMetadata` do an unlocked cross-process read-modify-write on `.ukit/install.json` — concurrent installs lose tracked-file entries → uninstall leaves orphaned managed files. Serialize both under `withFileLock`; lock-wait expiry → warn + skip write (explicit degrade, SPEC §14) rather than abort install or write unlocked.

## Target Files

- `src/core/metadata.js:38-97` — `writeInstallMetadata`: move the previousData read + merge + `writeJson` inside `withFileLock(installMetaPath, ...)`.
- `src/core/metadata.js:109-131` — `removeTrackedPathsFromMetadata`: same lock around read → filter → `writeJson`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | single writeInstallMetadata | files tracked, metadata written | tmp projectRoot, writes list |
| 2 | regression | two concurrent writeInstallMetadata calls | serialized: final install.json contains UNION of both writers' file entries (no lost update) | parallel invocations, disjoint writes |
| 3 | regression | concurrent write + removeTrackedPaths | removal applies to post-merge file set; no resurrected entries | overlapping paths across writers |
| 4 | edge (lock expiry) | lock held beyond maxWaitMs | warn issued, write skipped, function returns without throw | pre-held `.lock` dir |
| 5 | edge (corrupt prior) | install.json contains invalid JSON | treated as fresh (previousFiles=[]) or handled per readJsonIfExists contract — document actual behavior | corrupt fixture |

## Test Files

- `tests/core/installMetadata.test.js` `(new)` — all cases. tests-map.json lists `src/core/metadata.js` with an EMPTY tests array — this file is the new coverage; follow `tests/core/fileOpsLockSpin.test.js` lock-fixture conventions.

## Verification Commands

```bash
yarn vitest run tests/core/installMetadata.test.js tests/cli/uninstall.test.js tests/cli/installCommand.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Concurrent installs never lose tracked-file entries.
- [ ] Lock expiry degrades explicitly (warn + skip), never an unlocked write.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `withFileLock(filePath, fn, opts)` from `src/core/fileOps.js:229` — returns `undefined` on wait expiry (map to warn+skip).
- Produces: `writeInstallMetadata`/`removeTrackedPathsFromMetadata` signatures + install.json shape unchanged.

---

## Discussion

(chưa có comment)
