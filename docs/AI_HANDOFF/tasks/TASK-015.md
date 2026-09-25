# TASK-015 — async-lock: reap orphaned reclaim quarantine dirs (C79-21)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-021
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

A process dying between `quarantineReclaim`'s rename and rm leaves `*.lock.reclaim-<token>` dirs forever (2 leaked dirs already present in the live repo). Reap them lazily: on each lock-acquire attempt, best-effort sweep of sibling reclaim dirs older than staleMs.

## Target Files

- `.claude/ukit/runtime/async-lock.mjs:298-322` — add a `sweepStaleReclaims(lockPath)` helper invoked from the acquire path (bounded: one readdir on the lock's parent dir, rm dirs matching `<lock>.reclaim-*` older than staleMs; all failures swallowed).
- `template_project/.claude/ukit/runtime/async-lock.mjs` — identical edit (twins byte-identical).
- `tests/hooks/asyncLock.test.js` — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | lock acquire with clean parent dir | acquire works; sweep is a no-op | tmp dir |
| 2 | regression | stale `x.lock.reclaim-dead` dir present | dir removed during next acquire | fixture: reclaim dir w/ old mtime |
| 3 | edge (fresh reclaim) | reclaim dir newer than staleMs | NOT removed (could belong to a live reaper) | fixture w/ recent mtime |
| 4 | edge (readdir failure) | parent dir unreadable mid-acquire | sweep swallowed; lock acquisition unaffected | mock/stat failure |

## Test Files

- `tests/hooks/asyncLock.test.js` — all cases (file exists).

## Verification Commands

```bash
yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/withFileLock.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Stale reclaim dirs are reaped on subsequent acquires.
- [ ] Fresh reclaim dirs are never touched (no race with a live reaper).
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `RECLAIM_FILE`/`quarantineReclaim` internals, staleMs budget already parameterized.
- Produces: `withAsyncLock` contract unchanged; filesystem hygiene restored — `*.reclaim-*` dirs are transient again.

---

## Discussion

(chưa có comment)
