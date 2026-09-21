# SPEC — Cycle C43: Stall/hang fixes from AI_REPORT 2026-09-21-NORMAL_CHAT_STALL

Source: `docs/AI_REPORT/2026-09-21-NORMAL_CHAT_STALL.md` (file:line evidence pre-verified).
All edits land in `templates/` only — installed `.claude/`, `.omp/`, `.codex/` copies are
gitignored install artifacts synced by `ukit install` (verified: `diff -q` identical,
`git check-ignore` true). Changes must not break Claude Code, Codex, or omp.

## S1 — CX-8: atomic + locked route-state writes (route-task.mjs)

File: `templates/.claude/ukit/index/route-task.mjs` (~:993-995, :3820-3861).

- `skill-router-state.json` write (bare `fs.writeFile` ~:993-995) → write via
  tmp-file + `fs.rename` (atomic) AND under the same owner-token file lock protocol
  used by the locked writers (`async-lock.mjs` / `withFileLock` in token-utils).
  Reuse the existing lock helper already imported/available in the codebase; if
  route-task.mjs lacks one, import `withFileLock` from `../runtime/token-utils.mjs`
  (verify actual relative path) or replicate the tmp+rename + lock pattern used by
  `skill-router.sh` writers.
- `route-audit.json` merge (~:3820-3847, write ~:3858-3861) → same treatment: the
  read-modify-write must run inside the lock; write must be tmp+rename.
- Contract: a torn read (`parses as {}`) must become impossible; concurrent
  codex-writer vs claude/omp-writer must not lose updates.
- Edge cases: lock acquisition failure → follow the file's existing policy (the
  report notes skill-router.sh:219-223 guards torn reads; match that policy —
  fail-open with bounded wait is acceptable if that is the established pattern,
  but the write itself must still be atomic via tmp+rename). Non-EEXIST mkdir
  errors must not silently skip the lock.

## S2 — OMP-3/F-2: omp receipt double-record + harness label + exit-code extraction
- Set `UKIT_HARNESS=omp` in the env passed to `pi.exec` hook children so
  `record-execution.mjs` (defaults `harness:'claude-code'` at
  record-execution.mjs:72 `env.UKIT_HARNESS || 'claude-code'`) journals the
  correct harness.
- Remove exactly ONE of the two recording paths: either strip `record-execution`
  from the PostToolUse chain for omp, or drop the direct
  `recordExecutionReceipt({harness:'omp'})` call. Keep whichever single path
  preserves the most metadata; document the choice in the task Discussion.
- Harden `extractExitCode` — it lives in
  `templates/.claude/ukit/runtime/execution-ledger.mjs:406-424` (NOT in the
  bridge; the report's :541-544 anchor refers to the ledger function). Extend it
  to read omp `details` result shapes so a failing verification command
  produces `exitCode != 0` evidence.
- Contract: one tool result = one ledger receipt; a single failed test = streak 1,
  not 2; verification evidence satisfies `evidenceSatisfied`.

## S3 — RC-4 + OMP-1 + F-3 + F-4: breaker-freeze family

Files: `templates/.claude/ukit/runtime/async-lock.mjs` (:35,:38,:100-108,:134-194),
`templates/.claude/ukit/runtime/stop-coordinator.mjs` (:171,:474-487,:513),
`templates/.claude/ukit/runtime/execution-ledger.mjs` (:50-52,:875-880,:1245-1249,
:1572-1581,:1646-1655,:1706-1710), `templates/.omp/hooks/pre/ukit-bridge.js` (:851-864).

- async-lock: stale-lock reclaim must be possible WITHIN the caller's remaining
  budget. Intended reading (reviewer-tightened): effective stale threshold for a
  budgeted waiter is `min(LOCK_STALE_MS, caller's remaining budget)` AND the
  owner must be provably gone via the existing claim+quarantine protocol
  (:134-194) — a lock held by a live pid is NEVER reclaimed early, only truly
  stale locks become reclaimable sooner for a waiter that cannot outlast the
  full 10s. Keep the claim+quarantine protocol unchanged; only the staleness
  threshold seen by a budgeted waiter changes. Fix `isPidAlive` (:100-108)
  PID-reuse residual: a recycled pid must not permanently block reclaim — e.g.
  compare process start time or treat "pid alive but lock older than
  LOCK_STALE_MS" as reclaimable per the existing quarantine path.
- `bumpHandoffStallCount` (stop-coordinator.mjs:474-487): on lock-busy (`null`
  return) the release branch (:513) must still advance the stall streak — count
  lock-busy as a stall tick so `stopGateMaxStalledBlocks` (12) always advances.
- `bumpCompletionCrashStreak` (execution-ledger.mjs:1572-1581; bridge :851-864):
  catch path must increment/persist a real count (not always return 1) so the
  3-crash loud release is reachable; count lock-busy as a crash toward the streak.
- `handleEvaluateCrash` (execution-ledger.mjs:1646-1655): when the counter write
  fails, fail OPEN (release/loud-release) instead of unconditional
  `decision:block` — the counter exists to break infinite bounce; losing the
  count must not itself infinite-bounce.
- Journal-full (F-4, :875-880, :1245-1249, :1706-1710): at MAX_JOURNAL_RECORDS=128
  the continuation counter must still advance — allow the continuation-increment
  path to update the counter even when journal append is rejected (counter is
  state, not a journal row), so MAX_CONTINUATIONS=6 fires on time.
- Edge cases: lock held by a live legitimate holder must NOT be reclaimed early;
  reclaim only when stale per the adjusted threshold. Counter persistence failure
  must be logged (existing telemetry/logger) before releasing.

## S4 — F-5/F-5b: withFileLock policy unification + safe stale reclaim

File: `templates/.claude/ukit/runtime/token-utils.mjs` (:63-78,:122-124,:161-175,:206-208).

- Pick ONE policy for pressure/state files: fail-closed + journal like the ledger
  (per report §D item 4). `withFileLock` must NOT run the RMW unlocked after the
  5s wait — on lock timeout, skip the mutation and record a dropped-update
  journal/telemetry entry (callers: compact-threshold.mjs:1233-1257,
  reinject-context.mjs:151,203, output-compression.mjs:1267 — verify each tolerates
  a skipped update; they must, since losing an update was already the accepted
  outcome, now it is explicit and journaled instead of silent unlocked write).
- Port claim+quarantine stale reclaim from async-lock.mjs:134-194 into
  `withFileLock` (:161-175): after deciding a lock is stale, re-validate ownership
  (re-stat + compare mtime/token) before `fs.rm`, and claim/quarantine so a
  delayed observer cannot delete a successor's live lock.
- `writeJsonAtomic` (:63-72): handle EXDEV — when tmp-on-dest rename crosses
  mount boundaries, fall back to tmp in the same directory as destination (it
  already is) — the real fix: catch EXDEV and retry with `fs.copyFile`+`fs.rm`
  or write tmp on the destination filesystem explicitly; ensure pressure/receipt
  updates are not silently lost.
- Edge cases: concurrent withFileLock vs async-lock writers on the same file —
  identical protocol, no nested pairs (report verified); keep it that way.

## S5 — F-15: verifier-classification mismatch

File: `templates/.claude/ukit/runtime/execution-ledger.mjs` (:427-434,:560-565,
:1443-1449); possibly `templates/.claude/hooks/verification-guard.sh` (:144-176).

- When a broad suite was explicitly requested/approved (`explicitBroadRequested`),
  `evidenceSatisfied` must accept `scope='broad'` verification receipts instead of
  demanding `targetedVerificationSucceeded` whenever routedCommands exist.
- Implementation: thread `explicitBroadRequested` into `evidenceSatisfied`, or
  mint a receipt flag at record time that evidenceSatisfied honors.
- Contract: a passing, explicitly-approved `vitest run` satisfies Stop evidence
  even when the plan named `yarn test`.

## S6 — F-RC-2: hook-chain-runner emit paths must let the process die

File: `templates/.claude/ukit/runtime/hook-chain-runner.mjs` (:166-219,:565-635).

- On every verdict-emit path (:565-635), after stdout is written the process must
  be able to exit: call `process.exit(exitCode)` after flushing stdout, OR unref
  abandoned Promise.race losers / cancel via AbortController so no live ref'd
  libuv request pins the loop. Preferred: explicit `process.exit` on emit paths
  (runner is a short-lived hook process; abrupt exit after verdict is correct).
- Ensure stdout flush ordering: write verdict → `process.stdout.write` callback or
  `stdout.uncork`/drain → `process.exit`.
- Contract: a timed-out in-proc step emits its verdict AND the process exits
  promptly — the host never waits the full registered 30–73s timeout.

## S7 — F-10/OMP-2: omp Stop-path parity (handoff cursor, dedupe, lock budget)

File: `templates/.omp/hooks/pre/ukit-bridge.js` (:861-977).

- Port the handoff-cursor lane: while `docs/AI_HANDOFF/RUN.md` `Phase:` ∉
  {done, blocked}, omp `session_stop` must block with the cursor's `Next:` —
  mirror stop-coordinator.mjs:486-541 semantics including the
  `stopGateMaxStalledBlocks` breaker (which, post-S3, always advances).
- Add the double-Stop dedupe window (stop-coordinator.mjs:596-601) so a logical
  stop burns exactly one continuation.
- Add the 600ms lock budget equivalent (stop-coordinator.mjs:171) on the omp
  ledger-lock path.
- Edge case [INFERENCE in report]: nested task-agent `session_stop` events must
  not poison the session-keyed ledger — key by the session id carried in the
  payload; if absent, do not attribute to the parent session.

## S8 — OMP-6 + F-8 + CX-10: staging deadline, omp sessionId, codex verify commands

Files: `templates/.claude/ukit/runtime/hook-payload-store.mjs` (:71-95),
`templates/.omp/hooks/pre/ukit-bridge.js` (:403,:526-541,:821-827,:185-191),
`templates/.codex/settings.json` (:360-366).

- OMP-6: `createPayloadReference` staging (mkdirSync/writeFileSync/renameSync)
  must run under a REAL deadline. The only correct fix is async fs with a
  deadline race (AbortController/Promise.race) or offloading staging off the
  host event loop — a stalled SYNC fs call never returns, so no post-hoc
  deadline check can fire and the host loop is already frozen. On deadline
  expiry, fail-open: skip staging and pass the inline payload. A stalled mount
  must not freeze the omp host event loop.
- F-8: omp SessionStart payload must carry `session_id` so
  `reset-compact-pressure.sh` does not take the unknown-caller branch that `rm`s
  the whole `compact-pressure.json`. Thread the omp session id into the payload
  at ukit-bridge.js:821-827 / :185-191.
- CX-10: `requiredBeforeCompletion` in templates/.codex/settings.json (:360-366)
  must render only scripts that exist in the target project's package.json —
  mirror `verify-context.mjs:186-191` existence-check behavior: render
  `yarn lint`/`yarn typecheck` conditionally, or replace with a detected-scripts
  placeholder resolved at install time. If the template engine cannot detect
  scripts, emit a comment + a safe default (e.g. `yarn test` only when present)
  rather than permanently-failing commands.

## Test expectations

- Each task adds/updates vitest tests under `tests/` matching existing
  conventions (tests/hooks/*, tests/index/*, tests/core/*). Regression tests must
  fail on the pre-fix code: e.g. lock-busy stall streak advances; double-record
  produces one receipt; runner exits after verdict despite pinned loop;
  withFileLock timeout does not write unlocked; broad-approved suite satisfies
  evidence; omp stop honors RUN.md cursor.
- Full `yarn test` must stay green.
