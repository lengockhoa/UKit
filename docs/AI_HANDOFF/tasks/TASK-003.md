# TASK-003 — RC-4+OMP-1+F-3+F-4: breaker-freeze family

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S3
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Stale/leaked locks freeze the liveness breakers: `bumpHandoffStallCount` returns
null on lock-busy so the 12-block stalled-cursor breaker never advances;
`bumpCompletionCrashStreak` always returns 1 on catch so the 3-crash release is
unreachable; `handleEvaluateCrash` blocks forever when its counter write fails;
journal-full drops continuation increments so MAX_CONTINUATIONS fires late.
Make every breaker advance (or loudly release) even when the lock/counter is
unavailable, and let budgeted callers reclaim stale locks.

## Target Files

- `templates/.claude/ukit/runtime/async-lock.mjs` — stale reclaim within caller
  budget (:35,:38); isPidAlive PID-reuse (:100-108); claim+quarantine (:134-194)
- `templates/.claude/ukit/runtime/stop-coordinator.mjs` — bumpHandoffStallCount
  fail-open (:474-487,:513); LOCK_BUDGET_MS (:171)
- `templates/.claude/ukit/runtime/execution-ledger.mjs` — crash streak
  (:50-52,:1572-1581); handleEvaluateCrash fail-open (:1646-1655); journal-full
  continuation (:875-880,:1245-1249,:1706-1710)
- `templates/.omp/hooks/pre/ukit-bridge.js` — bumpCompletionCrashStreak call site
  (:851-864)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | bumpHandoffStallCount on lock-busy still advances stall streak | streak increments; breaker fires at cap | lock held by dead/other owner |
| 2 | edge | stale lock (> caller budget old) reclaimable by budgeted waiter | waiter acquires via claim+quarantine | lock file older than LOCK_MAX_SLICE_MS |
| 3 | edge | crash-counter write failure → loud release, not infinite block | handleEvaluateCrash releases + logs | counter path unwritable |
| 4 | regression | journal-full (128 rows) → continuation counter still reaches MAX_CONTINUATIONS=6 | RED before fix, GREEN after | journal at cap |
| 5 | regression | bumpCompletionCrashStreak catch path increments real count → 3-crash release reachable | RED before fix, GREEN after | forced ledger lock busy |

## Test Files

- `tests/hooks/asyncLock.test.js` — extend
- `tests/hooks/executionLedger.test.js` or `executionLedgerConcurrency.test.js` — extend
- `tests/hooks/stopCoordinator*.test.js` — extend if exists, else add to nearest stop-gate test file

## Verification Commands

```bash
yarn test tests/hooks/asyncLock.test.js tests/hooks/executionLedger.test.js tests/hooks/executionLedgerConcurrency.test.js
node --check templates/.claude/ukit/runtime/async-lock.mjs
node --check templates/.claude/ukit/runtime/stop-coordinator.mjs
node --check templates/.claude/ukit/runtime/execution-ledger.mjs
node --check templates/.omp/hooks/pre/ukit-bridge.js
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- TASK-002 (shares `templates/.omp/hooks/pre/ukit-bridge.js` AND
  `templates/.claude/ukit/runtime/execution-ledger.mjs`)

## Interfaces

- Consumes: `recordExecutionReceipt` harness fix from TASK-002 (same file, sequential)
- Produces: lock-budget + cursor-lane semantics reused by TASK-007 (omp Stop parity)

---

## Discussion

(chưa có comment)

---
