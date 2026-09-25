# TASK-014 — fileOps + resumable-run: atomic EXDEV publish via copy-up rename (C79-20)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-020
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

On EXDEV the fallback copies tmp DIRECTLY onto the live target — a non-atomic publish that exposes torn reads and crash-truncated state on union/bind mounts. Copy-up to a sibling temp first, then same-layer rename onto the target; direct copy remains only as last resort when the second rename also throws EXDEV.

## Target Files

- `src/core/fileOps.js:140-150` — EXDEV branch: `copyFile(tmp → filePath+'.exdev-<rand>')` then `rename(exdev → filePath)`; only on second EXDEV → direct `copyFile` (documented last resort); cleanup both temps in catch.
- `.claude/ukit/runtime/resumable-run.mjs:265-273` + `template_project/.claude/ukit/runtime/resumable-run.mjs` — BOTH twins, identical edit: same copy-up pattern in `writeJsonAtomic` (twins byte-identical today — keep them so).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | normal rename (no EXDEV) | file published atomically, content exact | tmp dir |
| 2 | regression | rename throws EXDEV once, second rename succeeds | copy-up path used; final content exact; no `.exdev-*` temp leaked | mock fs.rename: first call EXDEV |
| 3 | edge (double EXDEV) | both renames throw EXDEV | documented direct-copy fallback; content exact; no leaked temps | mock both renames EXDEV |
| 4 | edge (copy failure) | copy-up throws mid-copy | error propagates; live target NEVER touched/truncated; temps cleaned | mock copyFile ENOSPC |
| 5 | regression | resumable-run mirror EXDEV | identical copy-up behavior in `writeJsonAtomic` | mirror import + rename mock |

## Test Files

- `tests/core/fileOpsExdev.test.js` `(new)` — cases 1-4; follow `tests/core/fileOpsTransientRetry.test.js` mock conventions.
- `tests/core/resumableRun.test.js` — case 5 (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/fileOpsExdev.test.js tests/core/resumableRun.test.js tests/core/fileOpsLockSpin.test.js tests/core/fileOpsTransientRetry.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] EXDEV publish is atomic via copy-up + same-layer rename; direct copy only when rename is genuinely impossible.
- [ ] Crash mid-copy can never truncate the live target.
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `withTransientFsRetry` (already wraps the fs ops); no new imports needed.
- Produces: `writeFileAtomic`/`writeJsonAtomic` signatures + success-path semantics unchanged; temp artifacts `*.exdev-*` are internal and self-cleaned.

---

## Discussion

(chưa có comment)

## Progress

- 2026-09-25T23:21:00 · milestone: exdev-copy-up GREEN · last-green: vitest fileOpsExdev+resumableRun+fileOpsLockSpin+fileOpsTransientRetry 21/21 · files: src/core/fileOps.js, template_project/.claude/ukit/runtime/resumable-run.mjs, tests/core/fileOpsExdev.test.js, tests/core/resumableRun.test.js · drift: `.claude/ukit/runtime/resumable-run.mjs` listed as a twin is a gitignored installed copy — synced for byte-identity, not committed

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec014-2
SUMMARY: writeFileAtomic and the resumable-run writeJsonAtomic twin now publish atomically on EXDEV: copy the fully-written payload up to a sibling `<target>.exdev-*` temp on the destination mount, then same-layer rename onto the target; direct copy onto the live target remains only when the second rename also throws EXDEV, and both temps are always cleaned.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (happy rename, single-EXDEV copy-up, double-EXDEV direct-copy last resort, ENOSPC mid-copy never touches live target, resumable-run mirror)
FILES_CHANGED:
  - src/core/fileOps.js: EXDEV branch rewritten — copyFile(tmp → `<file>.exdev-<rand>`) then rename(exdev → filePath); second EXDEV falls back to documented direct copy; `.exdev-*` cleaned in finally
  - template_project/.claude/ukit/runtime/resumable-run.mjs: identical copy-up pattern in writeJsonAtomic (twin kept byte-identical; installed `.claude/` copy synced)
  - tests/core/fileOpsExdev.test.js: new — cases 1-4
  - tests/core/resumableRun.test.js: case 5 mirror test + vi import/restore
TESTS_ADDED:
  - tests/core/fileOpsExdev.test.js: publishes atomically via rename when no EXDEV occurs; copy-up + same-layer rename publishes atomically after a first EXDEV; falls back to direct copy only when the same-layer rename also throws EXDEV; never touches the live target when the copy-up write fails mid-copy
  - tests/core/resumableRun.test.js: copy-up + same-layer rename publishes the record after a first EXDEV
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/fileOpsExdev.test.js tests/core/resumableRun.test.js tests/core/fileOpsLockSpin.test.js tests/core/fileOpsTransientRetry.test.js
  result: 21 pass / 0 fail (4 test files)
  output_excerpt: |
    ✓ tests/core/fileOpsExdev.test.js (4 tests) 15ms
    ✓ tests/core/resumableRun.test.js (13 tests) 164ms
    ✓ tests/core/fileOpsLockSpin.test.js (2 tests) 517ms
    ✓ tests/core/fileOpsTransientRetry.test.js (2 tests) 42ms
    Test Files  4 passed (4)
    Tests  21 passed (21)
ISSUES: RED confirmed before fix — 3/4 fileOpsExdev assertions failed on old code (direct copy dest was live target; only 1 rename call) and mirror test failed (1 publish rename). `.claude/ukit/runtime/resumable-run.mjs` is gitignored (installed copy); edited+synced for byte-identity but not committed.
HANDOFF_TO_REVIEWER: yes — file-based handoff per handoff-fullstack I3; INDEX.md update is orchestrator-owned
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/fileOpsExdev.test.js tests/core/resumableRun.test.js tests/core/fileOpsLockSpin.test.js tests/core/fileOpsTransientRetry.test.js
  result: 21 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 5/5 cases (happy, single-EXDEV copy-up, double-EXDEV direct-copy last resort, ENOSPC mid-copy never touches live target, mirror); real assertion evidence in ISSUES
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/fileOps.js:162 — `exdevPath` is excluded from the outer-catch `fs.rm(tempPath)` only cleanup; a failure before the try (impossible today — only a const assignment precedes it) or a future edit re-ordering could leak the sibling temp. Acceptable as-is; finally-block covers all reachable paths.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Single-model host override applied (PLAN.md) — executor==reviewer accepted. `.claude/ukit/runtime/resumable-run.mjs` twin is gitignored (installed copy); verified byte-identical with template twin via diff. No lint/typecheck script exists in package.json — verification-command gate satisfied by targeted vitest run.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
