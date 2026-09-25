# TASK-010 — metadata: serialize install.json read-modify-write (C79-12)

- Status: `approved_minor`
- Size: `M`
- Owner: `-`
- Reviewer: `devin/swe-2`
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

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec010-2
SUMMARY: Moved the readJsonIfExists→merge→writeJson critical sections of writeInstallMetadata and removeTrackedPathsFromMetadata inside withFileLock(installMetaPath); lock-wait expiry now warns via console.warn and skips the write (explicit degrade, SPEC §14) instead of mutating install.json unlocked. Added additive lockStaleMs/lockMaxWaitMs test knobs mirroring eventStore.js convention.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented in tests/core/installMetadata.test.js
FILES_CHANGED:
  - src/core/metadata.js: both RMW flows serialized under withFileLock; sentinel return distinguishes "ran" from "lock expired"; warn+skip on expiry
  - tests/core/installMetadata.test.js: new coverage for all 5 cases
TESTS_ADDED:
  - tests/core/installMetadata.test.js: happy single write; concurrent union; concurrent write+remove; lock-expiry warn+skip; corrupt prior JSON
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/installMetadata.test.js tests/cli/uninstall.test.js tests/cli/installCommand.test.js
  result: 24 pass / 0 fail (3 files)
  output_excerpt: |
    ✓ tests/cli/installCommand.test.js (6 tests) 10ms
    ✓ tests/cli/uninstall.test.js (13 tests) 43ms
    ✓ tests/core/installMetadata.test.js (5 tests) 544ms
    Test Files  3 passed (3)
    Tests  24 passed (24)
RED evidence (pre-fix): concurrent-union, concurrent write+remove, and lock-expiry tests all FAILED (files=[] lost update; warn called 0 times; write ran unlocked). Post-fix all pass.
ISSUES: Case 5 documents existing contract — corrupt install.json throws SyntaxError (readJsonIfExists only swallows ENOENT); lock is still released on throw. yarn-vitest alias unavailable in worktree; equivalent binary used.
HANDOFF_TO_REVIEWER: yes — file-based handoff per handoff-fullstack pipeline
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/core/installMetadata.test.js tests/cli/uninstall.test.js tests/cli/installCommand.test.js
  result: 24 pass / 0 fail (3 files)
TEST_PLAN_COVERAGE: all-followed — 5/5 cases implemented with real assertions (union, write+remove serialization, expiry warn+skip, corrupt-prior contract)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-010.md (Executor Report) — RED evidence is described narratively (files=[] lost update; warn 0x; write ran unlocked) rather than pasted in a RED_OUTPUT field; contract-strict paste preferred next round
    - file: tests/core/installMetadata.test.js:89,113 — tests release the held lock via a fixed 150ms setTimeout; deterministic here because maxWaitMs=5000 >> 150ms, but a queued-poll release would be timing-free
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Correct root-cause fix — reuses withFileLock (no duplicate lock impl), expiry is fail-closed (warn+skip, journaled). User-layer ~/.ukit/install.json marker write (runInstallPipeline.js:306) is a different file/fixed shape, correctly out of scope. Single-model host override applied; model match not a refusal per cycle contract.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
