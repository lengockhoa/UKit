# TASK-027 — Preserve ledger evidence on lock timeout

- Status: `done`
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
- 2026-09-17T21:20:00+07:00 · milestone: fix-round-1-burst-regression · last-green: task §Verification Commands 86/86 and bounded ledger+parity regression 123/123 · files: tests/hooks/executionLedgerConcurrency.test.js, docs/AI_HANDOFF/tasks/TASK-027.md · drift: none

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

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: The reviewer's important finding is a destructive unlocked journal rewrite at the cited site in the pre-fix code. That exact rewrite is already gone from this worktree's base — commit `09b9475` ("R4.5 fix TASK-027 ledger overflow") replaced it with fail-closed backpressure at `appendJournalRecord`: the journal is never trimmed, and an append past `MAX_JOURNAL_RECORDS=128` returns `journal-full` (rejecting the producer) under a journal-local lock, so no unreconciled receipt is ever deleted. This round adds the missing deliverable the finding's remedy requires: a regression test that drives a >128-event contention burst and proves zero evidence loss, verified RED against the destructive rewrite and GREEN against the shipped backpressure.
DISCUSSION (decisions taken, no human available): (1) The finding's line reference (662-673) matched the pre-fix trim at commit `c439dd1`; the fix commit `09b9475` is an ancestor of this task's base, so no new source change is required — re-editing `templates/.claude/ukit/runtime/execution-ledger.mjs` would be an unrelated change and is explicitly out of scope beyond the finding. Source is left byte-identical to base (sha256 `e7a64e4495946811b04d62680df9f8b1a55f2bcea755428bdb1959180d41b15a`). (2) RED was produced by temporarily reintroducing the exact destructive trim, running the new test, then restoring byte-identically — the pre-fix module cannot produce the bank-based assertion surface, so this is the faithful reproduction of the cited code path.
RED_OUTPUT: `yarn vitest run tests/hooks/executionLedgerConcurrency.test.js -t ">128-event contention burst"` against the destructive trim reintroduced at `appendJournalRecord` — 1 failed | 7 skipped:
```
 × TASK-027 ledger lock-timeout journal protocol > regression: a >128-event contention burst preserves every unreconciled receipt 1268ms
   → expected [ 'burst-backlog-0', …(63) ] to deeply equal []
AssertionError: expected [ 'burst-backlog-0', …(63) ] to deeply equal []
- Expected
+ Received
  ❯ tests/hooks/executionLedgerConcurrency.test.js:377:102
Test Files  1 failed (1)
     Tests  1 failed | 7 skipped (8)
```
The received array is `burst-backlog-0` … `burst-backlog-63` — exactly the reviewer's "events 0–63 of 129": the trim rewrote the unlocked journal to its newest half, silently deleting 64 unreconciled receipts before any acquired lock could reconcile them.
FILES_CHANGED:
  - tests/hooks/executionLedgerConcurrency.test.js: new `regression: a >128-event contention burst preserves every unreconciled receipt` — 127-record backlog plus a 4-event contended burst (>128 total), asserting every backlog receipt survives in the journal, the burst boundary is exact (one free slot journals, the rest reject `journal-full`), and after reconcile the monotone evidence bank holds all 128 backlog targets with zero quarantines
  - docs/AI_HANDOFF/tasks/TASK-027.md: fix-round discussion, progress milestone, this report
  - templates/.claude/ukit/runtime/execution-ledger.mjs: no change — already carries the backpressure fix from `09b9475`; restored byte-identical after the RED reproduction (sha256 `e7a64e44…`)
TESTS_ADDED:
  - tests/hooks/executionLedgerConcurrency.test.js: `regression: a >128-event contention burst preserves every unreconciled receipt`
VERIFICATION:
  command: `yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js`
  result: 86 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/hooks/executionLedgerCli.test.js (78 tests)
    ✓ tests/hooks/executionLedgerConcurrency.test.js (8 tests)
      ✓ regression: lock timeout during an evidence write leaves main state untouched and journals the event once
      ✓ regression: a >128-event contention burst preserves every unreconciled receipt
    Test Files  2 passed (2)
    Tests  86 passed (86)
ADDITIONAL_VERIFICATION:
  command: `yarn vitest run tests/hooks/executionLedger.test.js tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js tests/hooks/asyncLock.test.js tests/hooks/stateConcurrencySweep.test.js tests/consistency/templateParity.test.js`
  result: 123 passed, 0 failed, exit code 0 — TASK-026 evidence bank, async-lock, concurrency sweep, and template↔live parity all green
ISSUES: none open. `templates/.claude/ukit/runtime/execution-ledger.mjs` is byte-identical to base; only `tests/` gained a tracked change. The worktree's gitignored live mirrors (`.claude/hooks`, `.claude/ukit/runtime`, `.omp/hooks/pre`) were materialized from templates so the parity test holds; they are untracked and do not enter copy-back.
HANDOFF_TO_REVIEWER: yes — fix round complete with fresh PASS output; reviewer must use a different model (`unic-smart`).
NEXT: ready for review; set TASK-027 to `pending_review` in INDEX.md via the reviewer pipeline.

## Reviewer Verdict (round 2)
VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS — `yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js` on current main: 86/86 pass, exit 0 (fresh run this turn).
ROUND_1_FINDING_STATUS: addressed — commit `09b9475` removed the destructive newest-half rewrite from `appendJournalRecord`; capacity is now enforced fail-closed (`journal-full` rejection) under a journal-local `withAsyncLock`, and commit `43bf5f2` adds a deterministic >128-event burst regression proving zero backlog loss. Source sha256 `e7a64e44…` matches the reported byte-identical base.
FINDINGS:
  critical: none
  important: templates/.claude/ukit/runtime/execution-ledger.mjs:844-855 — the drain-side consume still performs an unlocked journal rewrite that can silently delete an acknowledged receipt. `drainJournal`'s `commit` does `readFile(journalPath)` → prefix-check → `writeTextAtomic`/`fs.rm` while holding only the MAIN ledger lock; it never joins the journal-local `withAsyncLock(journalPath)` that `appendJournalRecord` (lines 709-731) serializes producers under. A timed-out writer's `fs.appendFile` that lands in the window between commit's `readFile` (line 847) and its `rm`/rename (lines 854-855) is overwritten or deleted, yet that producer already returned `journaled: true` — silent evidence loss, the same class the round-1 finding fixed on the producer side. Fix: run the commit's fresh-read + remainder-write/`rm` inside the same journal-local `withAsyncLock(journalPath)` (lock order main→journal is safe: appenders only reach the journal lock after failing the main lock, so no deadlock), or switch consume to a rename-segment protocol where appends always hit the live path. Add a regression that interleaves an acknowledged append with a drain consume.
  minor: none
NEXT_STATUS_FOR_INDEX: changes_requested

## Executor Report (fix round 2)

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
SUMMARY: Fixed the round-2 finding — the drain-side journal commit's readFile→rm/rename ran outside the journal-local `withAsyncLock`, so an acknowledged `journaled:true` append landing between the commit's fresh-read and its `rm`/`writeTextAtomic` was silently deleted. `drainJournal`'s commit now runs its fresh-read + remainder-write/`rm` inside `withAsyncLock(journalPath)` — the same lock `appendJournalRecord` serializes producers under — so an acknowledged append either lands before the commit's read (kept as remainder) or after the commit completes (writes to the new journal). Lock order is main→journal only (appenders take the journal lock precisely because the main lock was unavailable), so no deadlock. If the journal-local lock stays busy through the budget, commit skips the consume entirely — consumed lines re-drain as `seen` ids next time (no loss, no duplication). `signal`/`deadlineMs` are threaded from `recordLedgerEvent` into `drainJournal` for the commit's acquisition budget.
RED_EVIDENCE: `yarn vitest run tests/hooks/executionLedgerDrainCommitRace.test.js` against a temporary revert of the commit to the unlocked readFile→rm sequence — 1 failed: `journaled event … was lost: journal= seen=race-backlog-0 receipts=race-backlog-id,id-drain-race,id-final-race`. The fix was then restored byte-identically (sha256 match) and the test went GREEN (4 consecutive runs).
FILES_CHANGED:
- templates/.claude/ukit/runtime/execution-ledger.mjs: `drainJournal(target, { ledger, payload, signal, deadlineMs })`; commit wrapped in journal-local `withAsyncLock` (busy → skip consume, journal left intact); `recordLedgerEvent` passes `signal`/`deadlineMs` through.
- tests/hooks/executionLedgerDrainCommitRace.test.js: new regression — `vi.mock`s `node:fs/promises.readFile` to snapshot-stall the commit's second journal read, parks a real producer on a held journal-local lock until its main-lock budget expires, releases the lock inside the stalled read→rm window so the acknowledged append lands squarely in the pre-fix race window; asserts the journaled event survives in journal, `journalSeen`, or applied receipts.
- .claude/ukit/runtime/execution-ledger.mjs: gitignored live mirror re-materialized from the template for the parity test.
- docs/AI_HANDOFF/tasks/TASK-027.md: this report.
TESTS_ADDED:
- tests/hooks/executionLedgerDrainCommitRace.test.js: `regression: an acknowledged journaled append racing the drain commit is never deleted`
VERIFICATION:
  command: `yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js tests/hooks/executionLedgerDrainCommitRace.test.js`
  result: 87 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/hooks/executionLedgerConcurrency.test.js (8 tests)
    ✓ tests/hooks/executionLedgerCli.test.js (78 tests)
    ✓ tests/hooks/executionLedgerDrainCommitRace.test.js (1 test)
      ✓ regression: an acknowledged journaled append racing the drain commit is never deleted
    Test Files  3 passed (3)
    Tests  87 passed (87)
ADDITIONAL_VERIFICATION:
  command: `yarn vitest run tests/hooks/executionLedger.test.js tests/hooks/asyncLock.test.js tests/hooks/stateConcurrencySweep.test.js tests/consistency/templateParity.test.js tests/hooks/handoffResumeHook.test.js`
  result: 43 passed, 0 failed, exit code 0 — async-lock, concurrency sweep, handoff-resume, and template↔live parity all green
ISSUES: none open.
HANDOFF_TO_REVIEWER: yes — round-2 fix implemented with deterministic RED→GREEN regression; reviewer must use a different model (`unic-smart`).
NEXT: ready for review; set TASK-027 to `pending_review` in INDEX.md via the reviewer pipeline.

## Reviewer Verdict (round 3)
VERDICT: approved
REVIEWER_MODEL: claude-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS — `yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js` (+ `tests/hooks/executionLedgerDrainCommitRace.test.js`) on current main: 87/87 pass, exit 0 (fresh run this turn).
ROUND_2_FINDING_STATUS: addressed — commit `2ef75cd` wraps `drainJournal`'s commit (fresh-read + prefix-check + remainder-write/`rm`) in the SAME journal-local `withAsyncLock(journalPath)` that serializes `appendJournalRecord` producers (templates/.claude/ukit/runtime/execution-ledger.mjs:849-874), so an acknowledged `journaled:true` append either lands before the commit's read (kept as remainder) or after the consume completes. `signal`/`deadlineMs` are threaded from `recordLedgerEvent` (line 1059); semantics are an acquisition budget, consistent with the producer side. Lock order verified main→journal only: appenders take the journal lock precisely because the main lock failed, so no holder of the journal lock ever waits on main — no deadlock cycle. Busy journal lock skips the consume entirely; the ledger write already persisted `journalSeen`, so consumed lines re-drain as seen ids — no loss, no duplication. Installed mirror `.claude/ukit/runtime/execution-ledger.mjs` is byte-identical to the template (sha256 `926deb73…`).
INDEPENDENT_RED: reproduced this turn — temporarily reverted the template to `2ef75cd^` (sha `e7a64e44…`), ran `tests/hooks/executionLedgerDrainCommitRace.test.js` → 1 failed (`journaled event … was lost` at line 243), matching the executor's report; restored the fixed file byte-identically (sha `926deb73…`, git status clean). The test's stall-gate deterministically lands a real acknowledged append inside the commit's read→rm window on the unlocked path, and both post-fix contention orderings preserve the record — a faithful regression for the finding.
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
