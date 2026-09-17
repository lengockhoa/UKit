# TASK-024 — Serialize task-watchdog state updates

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H16

## Goal
Prevent last-writer-wins loss when concurrent Stop invocations update watchdog hard-block counts. Atomic rename must be paired with serialized read-modify-write.

## Target Files
- `.claude/ukit/runtime/task-watchdog.mjs`, template mirror — locked state mutation.
- `tests/hooks/taskWatchdog.test.js` — concurrent increment regression.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | 16 concurrent increments | persisted count is 16, not 1 |
| edge | stale lock owner | safely reclaimed under existing ownership rules |
| edge | lock deadline expires | typed fail-open result; no unlocked mutation |
| happy | one update | existing JSON schema preserved |

## Test Files
- `tests/hooks/taskWatchdog.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/taskWatchdog.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Every state mutation uses one lock-scoped read-modify-write.
- [ ] No mutation runs unlocked after acquisition timeout.
- [ ] Temp files are cleaned after success/failure.

## Dependencies
- TASK-028

## Interfaces
- Consumes: `mutateWatchdogState(statePath, updater, {signal,deadlineMs})`.
- Produces: committed state or explicit `lock-timeout` outcome.

## Discussion
State loss is reproduced by 16 workers. Keep the test deterministic with a barrier before writes.

- 2026-09-17 (executor): while running the cycle12 end-to-end suite as verification, discovered a PRE-EXISTING defect from TASK-014 (H01 bounded stdin transport): the driver reads the staged payload with `fs.readFileSync` but never required `fs`, so every payload read threw ReferenceError, was swallowed by the try/catch, and the hook silently degraded to a no-op (empty payload → irrelevant event → exit 0). Confirmed pre-existing: pure `main` files fail the same 5/16 cycle12 checks (`tests/handoff/**` is excluded from vitest, so the full-suite run never covered it). Fixed with the missing `const fs = require('fs')` — required in-domain, since the serialization work is dead code while the hook cannot read its payload. Live mirrors (`.claude/hooks/*`, `.claude/ukit/runtime/*`) refreshed inside the worktree for parity. TASK-027 scope (execution-ledger) untouched; INDEX.md untouched.

## Progress
- 2026-09-17T10:46:35+07:00 · milestone: RED confirmed · last-green: none (5/5 new tests fail for the expected reasons) · files: tests/hooks/taskWatchdog.test.js · drift: none
- 2026-09-17T10:47:39+07:00 · milestone: GREEN runtime · last-green: tests/hooks/taskWatchdog.test.js 5/5 pass · files: templates/.claude/ukit/runtime/task-watchdog.mjs · drift: none
- 2026-09-17T10:55:20+07:00 · milestone: GREEN driver · last-green: cycle12 taskWatchdog 16/16 pass · files: templates/.claude/hooks/task-watchdog.sh, tests/handoff/cycle12/taskWatchdog.test.mjs · drift: driver rewired to lock-scoped RMW per Acceptance Criterion 1; cycle12 fixture must stage the runtime's new async-lock.mjs sibling
- 2026-09-17T11:02:40+07:00 · milestone: verified · last-green: taskWatchdog 5/5 + asyncLock 10/10 + templateParity 2/2 + cycle12 16/16 + 6-concurrent-hook end-to-end sanity · files: templates/.claude/hooks/task-watchdog.sh, templates/.claude/ukit/runtime/task-watchdog.mjs, tests/hooks/taskWatchdog.test.js, tests/handoff/cycle12/taskWatchdog.test.mjs · drift: none

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- RED_OUTPUT:
  ```
  yarn vitest run tests/hooks/taskWatchdog.test.js   (before implementation)

  FAIL tests/hooks/taskWatchdog.test.js > task-watchdog mutateWatchdogState (TASK-024) > keeps all of 16 concurrent increments (persisted count is 16, not 1)
  TypeError: mutateWatchdogState is not a function
   ❯ tests/hooks/taskWatchdog.test.js:63:31
  FAIL ... > safely reclaims a stale lock owner under the existing ownership rules
  TypeError: mutateWatchdogState is not a function
  FAIL ... > returns a typed lock-timeout outcome and never mutates unlocked when the deadline expires
  TypeError: mutateWatchdogState is not a function
  FAIL ... > persists one update with the existing JSON schema preserved
  TypeError: mutateWatchdogState is not a function
  FAIL ... > cleans up the temp file when the state write fails
  AssertionError: expected [ Array(1) ] to deeply equal []
  - Array []
  + Array [
  +   "blocked.json.90692-1789616795292-51ab64b7a9b51.tmp",
  + ]

   Test Files  1 failed (1)
        Tests  5 failed (5)
  error Command failed with exit code 1.
  ```
- Verification Output:
  ```
  yarn vitest run tests/hooks/taskWatchdog.test.js
   ✓ tests/hooks/taskWatchdog.test.js (5 tests) 177ms
   Test Files  1 passed (1)
        Tests  5 passed (5)
  Done in 0.85s.

  yarn vitest run tests/hooks/asyncLock.test.js tests/consistency/templateParity.test.js
   ✓ tests/consistency/templateParity.test.js (2 tests) 4ms
   ✓ tests/hooks/asyncLock.test.js (10 tests) 1691ms
   Test Files  2 passed (2)
        Tests  12 passed (12)
  Done in 2.19s.

  node tests/handoff/cycle12/taskWatchdog.test.mjs
  ok - case 1 — hard trip on Stop emits decision=block with split instruction + state hardBlocks=1
  ok - case 5 — third hard evaluation degrades to advisory (no infinite block loop)
  ok - case 6 — PostToolUse Edit on hard-tripped task emits advisory only, NO decision
  all 16 checks passed
  ```
  Extra end-to-end sanity (not a § command): 6 concurrent real `task-watchdog.sh` Stop processes on a hard-tripped sandbox → exactly 2 emitted `decision":"block"`, 4 degraded to advisory, persisted `hardBlocks.TASK-901 === 2` (both bumps survived, none lost to last-writer-wins, none past the cap), `firstSeen` preserved, no `.lock`/`.tmp` residue.
- Status: PASS
- Note: Every state mutation now goes through one lock-scoped read-modify-write (`mutateWatchdogState`, reusing TASK-028's `withAsyncLock`): firstSeen anchoring in the Stop driver, and the cap-check+bump fused into a single critical section. Lock budget expiry yields the typed `{ ok: false, reason: 'lock-timeout' }` outcome and never writes unlocked (split path degrades to advisory so an unpersistable bump cannot restart the block loop). `writeState` cleans its temp file on failure. Also fixed the pre-existing H01 regression (missing `fs` require) that made the hook a silent no-op since TASK-014 — see Discussion. Unpacked artifact growth ~3KB, far under the 6,120,000 ceiling (headroom ~37KB at wave 3).

## Reviewer Verdict

VERDICT: critical_block
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical:
    - templates/.claude/ukit/runtime/async-lock.mjs:179 — stale-lock reclaim checks the old owner and then recursively removes the lock without revalidating ownership. Concurrent Stop processes that observed the stale lock can delete a newly acquired lock, enter overlapping read-modify-write sections, and lose hard-block increments; a 20-child-process stress run persisted 15–19 increments while every mutation reported success. Reclaim only when the lock still has the originally observed owner/token (or equivalent generation identity).
    - tests/hooks/taskWatchdog.test.js:84 — the 16-increment regression runs only concurrent promises in one Node process against a clean state, so it cannot detect the cross-process stale-reclaim race above. Add a separate-process concurrent case starting from one stale lock and require all increments to persist.
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: critical_block

## Executor Report (fix round 1)
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Fixed stale-lock reclaim TOCTOU by atomically quarantining the owner-validated lock generation before cleanup, preserving TASK-028 owner-stamp semantics. Added a separate-process stale-lock regression that requires all 16 concurrent watchdog increments to persist.
TEST_PLAN_FOLLOWED: task §4 / existing Test Cases + reviewer-required regression
FILES_CHANGED:
  - templates/.claude/ukit/runtime/async-lock.mjs: atomically claim and quarantine the validated stale lock generation; never recursively remove the live lock path after a race
  - tests/hooks/taskWatchdog.test.js: deterministic cross-process stale-reclaim concurrency regression
TESTS_ADDED:
  - tests/hooks/taskWatchdog.test.js: persists every increment when separate processes race to reclaim one stale lock
RED_EVIDENCE: yarn vitest run tests/hooks/taskWatchdog.test.js against baseline async-lock; failed at persisted count assertion (expected 16, received 15), with 9/10 tests passing.
GREEN_EVIDENCE: yarn vitest run tests/hooks/taskWatchdog.test.js; 10/10 tests passed.
VERIFICATION:
  command: yarn vitest run tests/hooks/taskWatchdog.test.js tests/hooks/asyncLock.test.js tests/hooks/stateConcurrencySweep.test.js tests/hooks/executionLedgerConcurrency.test.js
  result: 29 pass / 0 fail / exit code 0
  output_excerpt: |
    ✓ tests/hooks/executionLedgerConcurrency.test.js (5 tests) 3654ms
    ✓ tests/hooks/stateConcurrencySweep.test.js (2 tests) 519ms

    Test Files  4 passed (4)
         Tests  29 passed (29)
    Done in 4.88s.
ISSUES: none
HANDOFF_TO_REVIEWER: yes — reviewer is enabled and configured with a different model
NEXT: set TASK-024 to pending_review for independent review

## Reviewer Verdict (round 2)

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/ukit/runtime/async-lock.mjs:194-203 — if fs.rename(lockPath→quarantinePath) fails for a transient reason while the lock dir survives, the catch returns false without releasing this acquisition's `reclaim` claim, so the claim is only cleared via the stale-claim path once the claimant's pid dies (bounded by the acquisition budget → typed busy outcome; correctness unaffected, liveness edge only).
NOTES:
  - Model isolation: executor bao-sonnet, reviewer bao-opus — distinct, OK.
  - Round-1 critical #1 (async-lock.mjs stale-reclaim TOCTOU): FIXED. f1f26c6 serializes stale observers with an exclusive `wx` `reclaim` claim inside the observed generation, re-reads and owner-matches via sameLockOwner() before detaching, and detaches with an atomic same-directory rename to `<lock>.reclaim-<token>` — a successor lock at lockPath can never be reached by the cleanup; the catch never recursively removes lockPath.
  - Round-1 critical #2 (single-process regression could not exercise the cross-process race): FIXED. New test 'persists every increment when separate processes race to reclaim one stale lock' starts ONE dead-owner stale lock, pauses an observer child between owner-read and removal, runs 16 separate OS processes, and requires all 16 increments persisted. Reviewer built a scratch copy against the pre-fix async-lock (f1f26c6^): the test deterministically reproduces the race (15/16 persisted — lost increment), and passes on current main. True RED→GREEN.
  - Re-runs on current main: `yarn vitest run tests/hooks/taskWatchdog.test.js` → 10/10 PASS; shared-lock regression sweep (asyncLock 12 + stateConcurrencySweep 2 + templateParity 2) → 16/16 PASS; live mirror `.claude/ukit/runtime/async-lock.mjs` identical to template.
NEXT_STATUS_FOR_INDEX: approved_minor
