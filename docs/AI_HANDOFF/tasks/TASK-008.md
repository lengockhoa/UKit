# TASK-008 — auto-prune-bash: fail-closed lock via shared async-lock (C79-10)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`auto-prune-bash.sh`'s inline `withLock` calls `fn()` UNLOCKED on non-EEXIST errors and after maxWaitMs — violating the fail-closed policy its sibling `auto-allow-bash.sh` already follows. Replace the inline lock with the shared `async-lock.mjs` `withAsyncLock` contract: module missing → skip write; `!outcome.ok` → skip write; mutation only under a held lock.

## Target Files

- `template_project/.claude/hooks/auto-prune-bash.sh:143-183` — delete the inline `withLock`; route the settings/usage mutation through `withAsyncLock(usagePath, {deadlineMs: lockBudgetMs({hookDeadlineMs, startedAt})}, mutation)` exactly per `auto-allow-bash.sh:261-284` (incl. UKIT_RUNTIME_DIR resolution + missing-module fail-closed return).
- `.claude/hooks/auto-prune-bash.sh` — identical edit (twins byte-identical today — keep them so).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | lock acquired → mutation runs | settings/usage updated under lock; lock released after | fresh tmp usage/settings files |
| 2 | regression | lock held past deadline (busy) | `!outcome.ok` → NO write to settings/usage; hook exits 0 | pre-held lock dir w/ live pid |
| 3 | edge (error kind) | mkdir fails non-EEXIST (EACCES) | NO unlocked write; skip | unwritable lock parent |
| 4 | edge (missing module) | UKIT_RUNTIME_DIR absent/empty | fail-closed: no write, exit 0 | env without runtime dir |
| 5 | regression | concurrent prune + allow writers | both serialize; usage entries from both present | parallel invocations of both scripts |

## Test Files

- `tests/hooks/autoPruneLock.test.js` `(new)` — cases 1-5; follow `tests/hooks/autoPermissionHooks.test.js` spawn/fixture conventions (spawnSync the .sh with env, assert file state + exit code).

## Verification Commands

```bash
yarn vitest run tests/hooks/autoPruneLock.test.js tests/hooks/autoPermissionHooks.test.js tests/hooks/asyncLock.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] No code path in auto-prune runs the mutation without a held lock.
- [ ] Missing async-lock module → silent skip (exit 0), same as auto-allow.
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `withAsyncLock(lockTarget, {deadlineMs}, fn)` + `lockBudgetMs({hookDeadlineMs, startedAt})` from `../ukit/runtime/async-lock.mjs` (contract already exercised by auto-allow-bash.sh:261-284).
- Produces: identical settings/usage file semantics; behavior delta = writes skipped (not performed unlocked) when lock unavailable.

---

## Discussion

(chưa có comment)
