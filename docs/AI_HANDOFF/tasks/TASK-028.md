# TASK-028 — Replace blocking lock waits with abortable backoff

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H20,H21

## Goal
Provide one async lock utility whose acquisition budget fits inside the hook deadline and never blocks the event loop with `Atomics.wait`.

## Target Files
- `.claude/ukit/runtime/async-lock.mjs`, template mirror — mkdir lock, owner, stale reclaim, jittered backoff.
- `.claude/hooks/auto-allow-bash.sh`, `.claude/hooks/verification-guard.sh`, mirrors — adopt utility.
- `tests/hooks/asyncLock.test.js` — timing/ownership tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | lock held for 5 s under 8 s hook | acquisition exits at short configured slice; timer remains live |
| happy | uncontended lock | callback runs once and lock directory is removed |
| edge | stale owner PID/token | reclaim only after validated stale threshold |
| edge | abort while sleeping | immediate cancellation and no lock ownership leak |
| concurrency | 16 contenders | exactly one owner at a time |

## Test Files
- `tests/hooks/asyncLock.test.js`
- `tests/hooks/autoPermissionHooks.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/autoPermissionHooks.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No `Atomics.wait` in hook lock code.
- [ ] Lock budget derives from remaining hook deadline with reserve for cleanup.
- [ ] Timeout returns a policy-specific result; never runs mutation unlocked.

## Dependencies
- TASK-015

## Interfaces
- Consumes: `withAsyncLock(path,{signal,deadlineMs,staleMs},fn)`.
- Produces: fn result or typed busy/abort outcome.

## Discussion
Sensitive permission mutation remains fail-closed; liveness work must not authorize a command after lock failure.

## Progress
- 2026-09-17T09:22:00+07:00 · milestone: red-tests · last-green: RED confirmed — 10 asyncLock cases fail on missing `templates/.claude/ukit/runtime/async-lock.mjs`; 2 policy-flip hook tests fail against old 5s fail-open wait (5061ms/5055ms) · files: tests/hooks/asyncLock.test.js, tests/hooks/autoPermissionHooks.test.js · drift: tests/hooks/autoPermissionHooks.test.js listed in task Test Files; policy-flip updates mandated by Goal/Acceptance (fail-closed timeout)
- 2026-09-17T09:25:00+07:00 · milestone: async-lock-green · last-green: `yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/autoPermissionHooks.test.js` → 42/42 pass; contended lock cases exit at ~1.26s short slice (was 5s fail-open) · files: templates/.claude/ukit/runtime/async-lock.mjs, templates/.claude/hooks/auto-allow-bash.sh, templates/.claude/hooks/verification-guard.sh, tests/hooks/asyncLock.test.js, tests/hooks/autoPermissionHooks.test.js · drift: none
- 2026-09-17T09:29:00+07:00 · milestone: mirrors+verify · last-green: 49/49 across asyncLock + autoPermissionHooks + hookWatchdogCoverage + templateParity + stateConcurrencySweep; ompHookBridge 67/67 after gitignored worktree mirror of `.omp/hooks/pre/ukit-bridge.js` (pre-existing worktree drift, no tracked file touched) · files: docs/AI_HANDOFF/tasks/TASK-028.md · drift: task-file report update only; live mirrors `.claude/hooks/*`, `.claude/ukit/runtime/*` are gitignored copies of modified templates (task step 5, parity tests)

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- RED_OUTPUT: |
    Test Files  2 failed (2)
         Tests  12 failed | 30 passed (42)

     FAIL tests/hooks/asyncLock.test.js (10 cases) — all:
       Error: Failed to load url /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-028/templates/.claude/ukit/runtime/async-lock.mjs
       (resolved id: .../async-lock.mjs). Does the file exist?

     FAIL tests/hooks/autoPermissionHooks.test.js > auto-allow-bash hook > does not reclaim a stale-looking permission lock owned by a live process
       AssertionError: expected 5061 to be less than 5000
       ❯ tests/autoPermissionHooks.test.js:342:23

     FAIL tests/hooks/autoPermissionHooks.test.js > verification-guard hook > gives up at the short slice on a live-owner lock and skips the unlocked persist (TASK-028 fail-closed)
       AssertionError: expected 5055 to be less than 4500
       ❯ tests/autoPermissionHooks.test.js:1416:23
    (Old hooks rode out the full 5s fail-open bound — exactly the blocking wait TASK-028 removes.)
- Fix round 1 (pre-green): corrected test-side semantics — utility-level regression test now derives the budget via `lockBudgetMs` (per Interfaces: `deadlineMs` is the caller-derived budget; the short-slice cap lives in the helper); `maxWaitMs` cap expectation fixed; reworded prose that contained the literal string tripping the `/Atomics\.wait/` source scan; auto-allow settings read made tolerant of the file being absent under fail-closed skip.
- Verification Output: |
    $ yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/autoPermissionHooks.test.js
     ✓ tests/hooks/asyncLock.test.js (10 tests) 1703ms
     ✓ tests/hooks/autoPermissionHooks.test.js (32 tests) 10572ms
       ✓ auto-allow-bash > does not reclaim a stale-looking permission lock owned by a live process 1264ms
       ✓ verification-guard > keeps the event loop live under a contended lock so the self-deadline still fires 1259ms
       ✓ verification-guard > gives up at the short slice on a live-owner lock and skips the unlocked persist (TASK-028 fail-closed) 1269ms
     Test Files  2 passed (2)
          Tests  42 passed (42)
     Done in 11.10s.

    Wider targeted set (shared-code guard): asyncLock + autoPermissionHooks + hookWatchdogCoverage + templateParity + stateConcurrencySweep → Test Files 5 passed, Tests 49 passed; ompHookBridge → 67 passed.
- Acceptance criteria:
  - [x] No Atomics.wait in hook lock code — utility has none (source-scan test); both hooks no longer carry any inline lock code (grep clean; hookWatchdogCoverage enforces verification-guard).
  - [x] Lock budget derives from remaining hook deadline with reserve for cleanup — `lockBudgetMs({hookDeadlineMs, startedAt, reserveMs=500, maxWaitMs=1200})`, used by both hooks; unit-tested.
  - [x] Timeout returns a policy-specific result; never runs mutation unlocked — `withAsyncLock` resolves `{ok:false,reason:'busy'|'aborted'}` without invoking fn; auto-allow (sensitive permission settings) skips the mutation fail-closed → normal permission prompt; guard skips the advisory persist (re-recorded next uncontended run). Degraded-install fallback: auto-allow still skips (fail-closed); guard keeps the pre-utility unlocked persist for its advisory-only progress file.
- Status: PASS
- Note: Base fast-forwarded to main (e4b647a) inside the worktree to pick up TASK-015/TASK-016 as stated — branch had 0 unique commits. `auto-prune-bash.sh` still carries its own inline lock (not in Target Files — left untouched; protocol-compatible with the new utility). Live mirrors (gitignored, worktree-only): `.claude/hooks/*`, `.claude/ukit/runtime/*`, `.omp/hooks/pre/ukit-bridge.js`. INDEX.md untouched per instructions.

## Reviewer Verdict
VERDICT: critical_block
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: templates/.claude/ukit/runtime/async-lock.mjs:156-159 — if writing `owner` fails after `mkdir` succeeds, the utility still invokes `fn` under an unstamped lock and deliberately leaves the directory behind; after `staleMs`, another contender treats the missing owner as reclaimable and can delete that live holder's lock, allowing concurrent mutation. Remove the acquired directory and return/throw a fail-closed outcome before invoking `fn` when owner stamping fails.
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: critical_block

## Executor Report (fix round 1)
- STATUS: DONE
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- Finding fixed: `critical` — `templates/.claude/ukit/runtime/async-lock.mjs` owner-stamp failure
  now fails closed instead of entering the critical section under an unstamped (ownerless)
  lock. Before: a failed `owner` write still ran `fn` and left the directory behind; after
  `staleMs` another contender read the missing owner as reclaimable and could delete the live
  holder's lock, allowing concurrent mutation. Now the failed stamp undoes the mkdir (guarded
  so a directory re-stamped by another holder is never removed) and returns
  `{ ok:false, reason:'busy' }` with no callback — the same typed outcome every caller already
  handles. `ownerStamped` was replaced by `owned`, which is true only when both the mkdir and
  the stamp succeeded, so release still verifies against the recorded token. No `minor:`/`important:` findings existed.
  Protocol preserved: mkdir acquire, owner token, validated stale reclaim (live pid / live
  in-process holder never reclaimed), jittered async backoff, abortable wait, typed busy/abort
  envelope, no `Atomics.wait`.
- RED evidence (before the fix):
  ```
  $ yarn vitest run tests/hooks/asyncLock.test.js
   × owner-stamp failure > fails closed and removes the acquired lock when the owner stamp cannot be written
     → expected true to be false            // fn ran under the unstamped lock
   × owner-stamp failure > leaves no ownerless lock behind for a cross-process contender to reclaim
     → expected { ok: true, value: 'entered' } to match object { ok: false, reason: 'busy' }
   Test Files  1 failed (1)   Tests  2 failed | 10 passed (12)
  ```
- GREEN evidence (after the fix):
  ```
  $ yarn vitest run tests/hooks/asyncLock.test.js
   Test Files  1 passed (1)   Tests  12 passed (12)   Duration 1.84s

  $ yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/autoPermissionHooks.test.js
   Test Files  2 passed (2)   Tests  44 passed (44)   Duration 12.78s
  ```
- Broader targeted verification (all pass, no test weakened or deleted):
  ```
  $ yarn vitest run tests/hooks/taskWatchdog.test.js tests/hooks/executionLedger.test.js \
      tests/hooks/executionLedgerConcurrency.test.js tests/hooks/stopCoordinator.test.js \
      tests/hooks/stateConcurrencySweep.test.js tests/liveness/hangScenarios.test.js
   Test Files  6 passed (6)   Tests  70 passed (70)

  $ yarn vitest run tests/consistency/templateParity.test.js tests/consistency/hookWatchdogCoverage.test.js \
      tests/hooks/handoffResumeHook.test.js
   Test Files  3 passed (3)   Tests  11 passed (11)
  ```
- Tests added: `tests/hooks/asyncLock.test.js` — "fails closed and removes the acquired lock when
  the owner stamp cannot be written" (in-process, deterministic `fs.writeFile` fault injection on
  the `owner` path) and "leaves no ownerless lock behind for a cross-process contender to reclaim"
  (real child process, same fault injection, asserts typed busy + no leftover directory + the path
  is immediately reusable).
- Files changed: `templates/.claude/ukit/runtime/async-lock.mjs`, `tests/hooks/asyncLock.test.js`.
  Live `.claude/` mirrors were seeded in the worktree only (gitignored) and are not tracked source.
- Note: `deadlineMs`/`staleMs`/`signal` contracts and the `{ok,reason,waitedMs}` envelope are
  unchanged, so `execution-ledger`, `task-watchdog`, `stop-coordinator`, `auto-allow-bash.sh`,
  and `verification-guard.sh` callers needed no edits.
- Commit: `handoff/fix-task-028` worktree — `8b5d2ef` milestone: red-task-028, `35e443b`
  milestone: green-task-028 (+ verification-only follow-up commit).
- Index status: `pending_review`.

## Reviewer Verdict (round 2)
VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS — `yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/autoPermissionHooks.test.js` on main (723e102): 2 files, 47/47 tests pass; fix commit 45077ce is an ancestor of HEAD.
FINDINGS:
  critical: none — round-1 critical resolved: on owner-stamp failure the utility now guards-undoes the mkdir (only removes the dir when unstamped or still stamped with this acquisition's token), drops the in-process holder entry, and returns `{ok:false, reason:'busy'}` without invoking `fn`; `owned` gates the release path so only stamped acquisitions release. Covered by 2 new regression tests (in-process fault injection + real child process asserting no leftover dir and immediate reusability).
  important: none
  minor: templates/.claude/ukit/runtime/async-lock.mjs:263-268 — the `!current → rm` undo can theoretically remove a successor's still-unstamped dir if the failed holder's dir was reclaimed inside the readLockOwner→rm window; only reachable with staleMs≈0 (default 10s) and the successor's own stamp then fails closed too. Non-blocking; acceptable residual.
NEXT_STATUS_FOR_INDEX: approved
