# TASK-003 — RC-4+OMP-1+F-3+F-4: breaker-freeze family

- Status: `pending_review`
- Size: `L`
- Owner: `Exec003`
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

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp (Oh My Pi)
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec003
SUMMARY: Breaker-freeze family fixed across the shared runtime and the omp bridge.
  async-lock: budgeted waiters reclaim stale locks at min(LOCK_STALE_MS, remaining
  budget) when the stamped owner is provably gone; owner/reclaim stamps now carry
  `pstart` (process start time) so a recycled pid is detected via `ps -o lstart=`
  instead of probing alive forever. stop-coordinator: bumpHandoffStallCount counts
  lock-busy as a stall tick (best-effort unlocked RMW) so the 12-block breaker
  always advances. execution-ledger: handleEvaluateCrash fails OPEN (loud release)
  when the crash counter cannot persist; journal-full/unavailable continuation and
  notified events land in a `<ledger>.continuations.json` sidecar merged by
  readExecutionLedger and folded into the ledger by the next committed write, so
  MAX_CONTINUATIONS=6 fires on time. ukit-bridge: bumpCompletionCrashStreak keeps
  an in-memory per-root streak when the streak file cannot persist, so the 3-crash
  loud release is reachable.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented as regression tests.
FILES_CHANGED:
  - templates/.claude/ukit/runtime/async-lock.mjs: pstart stamps + recordedProcessGone
    (ps lstart probe) + budgeted effective stale threshold; ownerless locks keep the
    full stale threshold (mid-stamp holders protected)
  - templates/.claude/ukit/runtime/stop-coordinator.mjs: bumpHandoffStallCount
    fail-open toward incrementing on lock-busy
  - templates/.claude/ukit/runtime/execution-ledger.mjs: handleEvaluateCrash loud
    release on counter-write failure; continuation sidecar (path/merge/bump) wired
    into readExecutionLedger + recordLedgerEvent (journal-full + commit-fold)
  - templates/.omp/hooks/pre/ukit-bridge.js: crashStreakFallback Map + pi logger on
    persistence failure; reset clears both stores
TESTS_ADDED:
  - tests/hooks/asyncLock.test.js: 4 tests (budgeted dead-owner reclaim, live-owner
    guard, pstart-mismatch reclaim, pstart-match guard)
  - tests/hooks/stopCoordinator.test.js: 1 test (lock-busy stall streak reaches cap)
  - tests/hooks/executionLedgerConcurrency.test.js: 2 tests (journal-full
    continuation reaches MAX_CONTINUATIONS; sidecar fold-back on next commit)
  - tests/hooks/executionLedgerCli.test.js: 1 test (unwritable crash counter → loud
    release, not infinite block)
  - tests/hooks/ompHookBridge.test.js: 1 test (unwritable streak file → cap reached,
    loud release)
RED_OUTPUT: |
  asyncLock: 2 failed (budgeted reclaim, pstart-mismatch) / 2 invariant guards pass
  stopCoordinator: expected 'block' to be 'advisory' (streak froze at null)
  executionLedgerConcurrency: expected 5 to be 6 (continuationCount never advanced)
  executionLedgerCli: expected decision:block → got block (pre-fix emitted block
    instead of loud release)
  ompHookBridge: expected 6 to be <= 3 (streak pinned at 1, never released)
VERIFICATION:
  command: vitest run tests/hooks/asyncLock.test.js tests/hooks/executionLedger.test.js tests/hooks/executionLedgerConcurrency.test.js (worktree, main-repo vitest binary)
  result: 47 pass / 0 fail
  command: node --check on all 4 edited files
  result: all OK
  command: vitest run tests/hooks/ (full hooks suite, 988 tests)
  result: 986 pass / 2 fail — both pre-existing mirror drift on main itself
    (skill-router.sh, context-hardcap-gate.sh differ between installed .claude/
    and templates/ on the BASE commit; files untouched by this task)
  output_excerpt: |
    Test Files 3 passed (3) — asyncLock/executionLedger/executionLedgerConcurrency: 47 tests
    Test Files 2 failed | 49 passed (51) — full hooks: 986 passed, 2 failed
    FAIL contextHardcapGate.test.js > template and installed mirror stay byte-identical
    FAIL skillRouterHook.test.js > live and template skill-router hooks byte-identical
    (verified: `diff -q .claude/hooks/<f> templates/.claude/hooks/<f>` differs on
    main BEFORE this task — installed-mirror drift, not a regression)
ISSUES: The worktree lacks gitignored installed mirrors (.claude/, .omp/); synced
  locally for verification only (untracked, not committed). The 2 remaining suite
  failures are pre-existing drift on main, unrelated to this change.
HANDOFF_TO_REVIEWER: yes — all acceptance tests pass; spec §S3 implemented verbatim
  including the reviewer-tightened reading (live-pid locks never reclaimed early;
  ownerless locks keep full stale threshold).
NEXT: ready for review

## Progress

- 2026-09-21T21:20:00+07:00 · milestone: RED · last-green: none · files: tests/hooks/asyncLock.test.js, tests/hooks/stopCoordinator.test.js, tests/hooks/executionLedgerConcurrency.test.js, tests/hooks/executionLedgerCli.test.js, tests/hooks/ompHookBridge.test.js · drift: none
- 2026-09-21T21:35:00+07:00 · milestone: GREEN · last-green: 47/47 targeted + 986/988 hooks suite (2 pre-existing mirror-drift failures on main) · files: templates/.claude/ukit/runtime/async-lock.mjs, templates/.claude/ukit/runtime/stop-coordinator.mjs, templates/.claude/ukit/runtime/execution-ledger.mjs, templates/.omp/hooks/pre/ukit-bridge.js · drift: none

---
