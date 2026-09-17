# TASK-027 — Preserve ledger evidence on lock timeout

- Status: `in_progress`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H19

## Goal
Never mutate execution-ledger state unlocked after lock acquisition expires. Preserve evidence in a bounded append journal and reconcile it under the next acquired lock.

## Target Files
- `.claude/ukit/runtime/execution-ledger.mjs`, template mirror — journal/reconcile protocol.
- `tests/hooks/executionLedgerConcurrency.test.js` — contention/crash regressions.

## Progress
- 2026-09-17T17:24:00+07:00 · milestone: journal-overflow-fix-verified · last-green: targeted TASK-027 verification 84/84 and ledger/concurrency regression suites 116/116 · files: templates/.claude/ukit/runtime/execution-ledger.mjs, tests/hooks/executionLedgerConcurrency.test.js, docs/AI_HANDOFF/tasks/TASK-027.md · drift: none

## Test Cases (TDD)

| Type | Test | Expected |
|---|---|---|
| regression | lock timeout during evidence write | main state untouched; event journaled once |
| happy | uncontended write | event commits directly and journal remains empty |
| edge | 16 concurrent writers | reconcile without evidence/counter loss or duplication |
| edge | malformed journal record | quarantine/report record; valid records continue |
| crash | process exits before rename | prior main ledger remains parseable |

## Test Files
- `tests/hooks/executionLedgerConcurrency.test.js`
- `tests/hooks/executionLedgerCli.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No ledger read-modify-write occurs without ownership of its lock.
- [ ] Journal records are route-scoped, idempotent, bounded, and atomic.
- [ ] Reconciliation occurs within the caller deadline.

## Dependencies
- TASK-028

## Interfaces
- Consumes: `recordLedgerEvent(event,{signal,deadlineMs})`.
- Produces: `{committed|journaled|rejected, eventId}`.

## Discussion
Never include prompt bodies or detected secrets in journal records; store hashes and safe metadata only.

### 2026-09-17 · executor: claude-code/bao-sonnet
The reviewer’s overflow finding was resolved with fail-closed backpressure: the journal is never trimmed, and a full bounded journal rejects the new event as `journal-full`. Journal admission now serializes the capacity check and append under a journal-local lock, so concurrent producers cannot exceed the 128-record bound. Existing receipt schema and sanitization are unchanged.

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- Status: PASS

## Executor Report (fix round 1)
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Replaced the reviewer-identified destructive journal overflow rewrite with fail-closed backpressure. Journal admission is serialized under a journal-local lock, preserving all existing unreconciled records and enforcing the 128-record producer bound under concurrent writers.
TEST_PLAN_FOLLOWED: task Test Cases plus inline overflow and concurrent-admission regressions
RED_OUTPUT: `yarn vitest run tests/hooks/executionLedgerConcurrency.test.js -t "overflow"` against the pre-change implementation — 1 failed, 5 skipped; the overflow test reported `expected undefined to be true` because the old code accepted the 129th event instead of rejecting it.
FILES_CHANGED:

  - docs/AI_HANDOFF/tasks/TASK-027.md: fix-round discussion, progress milestone, and executor report

  - templates/.claude/ukit/runtime/execution-ledger.mjs: serialize journal capacity check and append; reject full or unavailable journal without mutating existing evidence
  - tests/hooks/executionLedgerConcurrency.test.js: add deterministic full-journal preservation and concurrent admission-capacity regressions
TESTS_ADDED:
  - templates/.claude/ukit/runtime/execution-ledger.mjs: serialize journal capacity check and append; reject full or unavailable journal without mutating existing evidence
  - tests/hooks/executionLedgerConcurrency.test.js: add deterministic full-journal preservation and concurrent admission-capacity regressions
TESTS_ADDED:
  - tests/hooks/executionLedgerConcurrency.test.js: `overflow: a full journal rejects new evidence without deleting unreconciled records`; `edge: concurrent journal admission never exceeds the bounded producer capacity`
VERIFICATION:
  command: `yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js`
  result: 84 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/hooks/executionLedgerCli.test.js (77 tests)
    ✓ tests/hooks/executionLedgerConcurrency.test.js (7 tests)
    Test Files 2 passed (2)
    Tests 84 passed (84)
    Duration 6.36s
ADDITIONAL_VERIFICATION:
  command: `yarn vitest run tests/hooks/executionLedger.test.js tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js tests/hooks/asyncLock.test.js tests/hooks/stateConcurrencySweep.test.js`
  result: 116 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/hooks/asyncLock.test.js (12 tests)
    ✓ tests/hooks/executionLedgerCli.test.js (77 tests)
    ✓ tests/hooks/executionLedger.test.js (18 tests)
    ✓ tests/hooks/executionLedgerConcurrency.test.js (7 tests)
    ✓ tests/hooks/stateConcurrencySweep.test.js (2 tests)
    Test Files 5 passed (5)
    Tests 116 passed (116)
ISSUES: none. `git diff --check` passed. No version bump, publish, push, PLAN.md, INDEX.md, or main-worktree changes performed.
HANDOFF_TO_REVIEWER: yes — reviewer is enabled and must use a different model (`unic-smart`) per configuration.
NEXT: ready for review; set TASK-027 to `pending_review` in INDEX.md by the orchestrator/reviewer pipeline.

---

## Reviewer Verdict

### RED_OUTPUT (tests/hooks/executionLedgerConcurrency.test.js against pre-change fail-open ledger)
```
 ❯ tests/hooks/executionLedgerConcurrency.test.js (5 tests | 5 failed) 7568ms
   × regression: lock timeout during an evidence write leaves main state untouched and journals the event once 2531ms
     → expected undefined to be true // Object.is equality
   × happy: an uncontended write commits directly and the journal stays empty 9ms
     → expected undefined to be true // Object.is equality
   × edge: 16 concurrent writers reconcile without evidence loss or duplication 2521ms
     → expected undefined to be true // Object.is equality
   × edge: a malformed journal record is quarantined and reported while valid records continue 2506ms
     → expected undefined to be true // Object.is equality
   × crash: a writer that exits before the rename leaves the prior main ledger parseable 5ms
     → expected undefined to be true // Object.is equality

 FAIL  ... > regression: lock timeout during an evidence write leaves main state untouched and journals the event once
AssertionError: expected undefined to be true // Object.is equality
 ❯ tests/hooks/executionLedgerConcurrency.test.js:135:30
    135|     expect(result.journaled).toBe(true);
```
(Also RED: the rewritten contract test in executionLedgerCli.test.js — "journals evidence fail-closed inside 4s when the lock is held". Totals: 6 failed | 74 passed.)

### Verification Output (`yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js`, fresh in final turn)
```
 ✓ tests/hooks/executionLedgerCli.test.js (75 tests) 3501ms
   ✓ ledger lock waits stay under the hook child budget > journals evidence fail-closed inside 4s when the lock is held, then reconciles on the next acquired lock 1213ms
 ✓ tests/hooks/executionLedgerConcurrency.test.js (5 tests) 3643ms
   ✓ TASK-027 ledger lock-timeout journal protocol > regression: lock timeout during an evidence write leaves main state untouched and journals the event once 1209ms
   ✓ TASK-027 ledger lock-timeout journal protocol > edge: 16 concurrent writers reconcile without evidence loss or duplication 1220ms
   ✓ TASK-027 ledger lock-timeout journal protocol > edge: a malformed journal record is quarantined and reported while valid records continue 1208ms
 Test Files  2 passed (2)
      Tests  80 passed (80)
```
Bounded regression (same turn): `yarn vitest run tests/hooks/` → 22 files, 474/474 pass. `tests/integration/packageArtifact.test.js` → 7/7 (artifact size ceilings hold). Lint: N/A per task (no lint config in repo).

### Implementation summary
- `templates/.claude/ukit/runtime/execution-ledger.mjs`: ledger locking switched from fail-open `withFileLock` (2.5s wait, then ran the RMW unlocked) to fail-closed `withAsyncLock` (TASK-028 module, 1.2s `LOCK_MAX_SLICE_MS` budget; `signal`/`deadlineMs` pass-through). All mutations now flow through one exported protocol, `recordLedgerEvent(event, {projectRoot, payload, signal, deadlineMs, routeState, fallbackLedger})`, producing `{committed|journaled|rejected, eventId}`:
  - `recordExecutionReceipt` classifies the receipt (kind/file/command/targeted-broad scope) from a read-only route read before locking, then delegates. Untracked tools reject without locking (same no-write behavior as before).
  - Lock busy/aborted → main ledger untouched; event appended ONCE to `<ledger>.journal` (JSONL, per-session, route-scoped by `sessionKey`), receipt fields whitelisted (ts/kind/toolName/toolUseId/success/exitCode/file/command/scope) — no error text, tool output, or prompt bodies.
  - Every acquired lock first drains the journal (idempotent by `eventId` deduped against bounded `ledger.journalSeen`; malformed/torn lines quarantined to `<ledger>.journal.quarantine` and counted in `ledger.journalQuarantined`), then applies the caller's event, then writes the ledger once atomically; the journal is consumed only AFTER that write lands (crash-safe: replay re-applies/dedupes). Drain preserves records appended while the lock was held (append-only prefix protocol).
  - `incrementContinuation` / `markNotified` / `noteStopProgress` now route through the same protocol (continuation/notified/stop-progress event types), closing the last unlocked-RMW paths. Receipt application (flags, streaks, verification-loop blockers) is shared by live and replayed receipts via `applyReceiptToLedger`; `carriedEvidenceLedger` carries `journalSeen` across re-keys.
- Acceptance criteria: (1) no ledger RMW without lock ownership — writes happen only inside the acquired critical section; (2) journal records route-scoped, idempotent, bounded (`MAX_JOURNAL_RECORDS=128` append cap, `MAX_JOURNAL_SEEN=64`, quarantine capped at 32 lines), atomic per record; (3) reconciliation happens inside the acquiring caller's call/deadline budget.
- Live mirrors materialized inside the worktree from templates (`.claude/hooks/*`, `.claude/ukit/runtime/*`, `.omp/hooks/pre/ukit-bridge.js`) — gitignored, so parity tests pass; nothing outside `templates/`+`tests/` is tracked-changed.

FILES_CHANGED:
- templates/.claude/ukit/runtime/execution-ledger.mjs: fail-closed lock/journal/reconcile protocol (see above)
- tests/hooks/executionLedgerConcurrency.test.js: new — 5 task Test-Case rows (regression/happy/16-writer edge/malformed-journal edge/crash)
- tests/hooks/executionLedgerCli.test.js: held-lock contract test rewritten to fail-closed+journal; scratch runtime copies ship async-lock.mjs
- tests/hooks/handoffResumeHook.test.js: scratch runtime copy ships async-lock.mjs (new sibling import)
TESTS_ADDED:
- tests/hooks/executionLedgerConcurrency.test.js: all 5 listed in this task's Test Cases table
ISSUES: none open. Note: the 16-writer/malformed tests intentionally drive the 1.2s busy slice (~1.2-1.4s each) to exercise the journal path deterministically.
HANDOFF_TO_REVIEWER: yes — implementation + fresh verification complete in this turn.
NEXT: ready for review (INDEX.md untouched per instructions).

## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: templates/.claude/ukit/runtime/execution-ledger.mjs:662-673 — when a lock remains contended past 128 journaled events, appendJournalRecord rewrites the unlocked journal to retain only its newest half before appending. This silently deletes receipts (e.g. events 0–63 of 129) before any acquired lock can reconcile them, violating the goal to preserve execution-ledger evidence; enforce a bounded producer/backpressure or a lossless rollover/reconciliation protocol instead.
  minor: none
NEXT_STATUS_FOR_INDEX: changes_requested
