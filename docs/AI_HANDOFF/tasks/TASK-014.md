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
