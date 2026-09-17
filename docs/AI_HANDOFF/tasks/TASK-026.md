# TASK-026 — Add vibecode liveness circuit breaker

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H18

## Goal
Preserve vibecode autonomy while preventing evidence-free Stop continuation from looping without an absolute liveness escape.

## Target Files
- `.claude/ukit/runtime/execution-ledger.mjs`, template mirror — progress-aware breaker.
- `tests/hooks/executionLedger.test.js` — continuation 0/6/20/100 regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | vibecode no progress through cap | final notice then loud release |
| progress | new write/test evidence before cap | breaker resets for current route only |
| edge | same evidence replayed | hash unchanged; does not reset breaker |
| compatibility | ordinary autonomy | existing `MAX_CONTINUATIONS=6` behavior unchanged |

## Test Files
- `tests/hooks/executionLedgerCli.test.js`
- `tests/hooks/completionGateWrapper.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/executionLedgerCli.test.js tests/hooks/completionGateWrapper.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Vibecode has a documented finite no-progress ceiling.
- [ ] Genuine new route-owned evidence resets the no-progress counter.
- [ ] Breaker releases loudly; it never fabricates completion.

## Dependencies
- TASK-027

## Interfaces
- Consumes: route evidence digest and continuation state.
- Produces: `{continue,capped,finalNotice,noProgressCount}`.

## Discussion
This is not the ordinary cap copied verbatim: vibecode may continue longer only while verifiable progress occurs.

- 2026-09-17 executor: chose a **no-progress digest** design. Verifiable progress = a NEW distinct successful write target or NEW distinct successful verification command (set membership over ledger receipts, hashed). Replaying the same evidence leaves the hash unchanged, so it never resets the breaker; reads are deliberately excluded (an endless read loop must not be an infinite liveness escape). The breaker state (`noProgressCount`, `lastProgressDigest`) is carried within the same promptKey (per-route), and drops with a genuinely new prompt. Ceiling: `VIBECODE_NO_PROGRESS_CAP = 20` (task table 0/6/20/100), releasing with the same two-phase shape as the ordinary cap: one final notice, then a loud capped stop naming missing evidence. Never fabricates completion.

## Progress
- 2026-09-17T11:25:13+07:00 · milestone: RED confirmed · last-green: none (13 new breaker tests fail for the expected reason: no noProgressCount field, vibecode never final-notices/caps) · files: tests/hooks/executionLedger.test.js, tests/hooks/executionLedgerCli.test.js · drift: none
- 2026-09-17T11:27:30+07:00 · milestone: GREEN — vibecode no-progress breaker · last-green: tests/hooks/executionLedger.test.js 18/18 pass · files: templates/.claude/ukit/runtime/execution-ledger.mjs, tests/hooks/executionLedger.test.js · drift: none
- 2026-09-17T11:29:30+07:00 · milestone: verified — task commands + neighbor suites green · last-green: §Verification Commands 81/81 pass; templateParity+ompHookBridge+executionLedgerConcurrency+executionLedger 98/98 pass · files: .claude/hooks/* + .claude/ukit/runtime/* + .omp/hooks/pre/ukit-bridge.js (worktree live mirrors copied from templates for parity tests, gitignored) · drift: live mirrors are gitignored byte-copies of templates/ required by tests/consistency/templateParity.test.js inside this worktree

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- RED_OUTPUT (pasted):
  ```
  FAIL  tests/hooks/executionLedger.test.js > vibecode liveness circuit breaker (TASK-026) > continuation 0: an evidence-free vibecode run still continues (autonomy preserved)
  FAIL  tests/hooks/executionLedger.test.js > vibecode liveness circuit breaker (TASK-026) > continuation 20: no progress through the cap gets the single final notice
  FAIL  tests/hooks/executionLedger.test.js > vibecode liveness circuit breaker (TASK-026) > past the final notice the breaker releases loud and capped, still naming missing evidence
  FAIL  tests/hooks/executionLedger.test.js > vibecode liveness circuit breaker (TASK-026) > continuation 100: a huge no-progress streak stays released — the escape is absolute
  FAIL  tests/hooks/executionLedger.test.js > vibecode liveness circuit breaker (TASK-026) > continuation 100 with verifiable progress at every step keeps vibecode running
  FAIL  tests/hooks/executionLedger.test.js > vibecode breaker progress bookkeeping on the real ledger > the first continuation starts the breaker at zero (not counted as no-progress)
  FAIL  tests/hooks/executionLedger.test.js > vibecode breaker progress bookkeeping on the real ledger > replaying the SAME evidence does not reset the breaker — the digest is unchanged
  FAIL  tests/hooks/executionLedger.test.js > vibecode breaker progress bookkeeping on the real ledger > genuinely new write evidence resets the no-progress counter for the current route
  FAIL  tests/hooks/executionLedger.test.js > vibecode breaker progress bookkeeping on the real ledger > genuinely new successful test evidence resets the no-progress counter
  FAIL  tests/hooks/executionLedger.test.js > vibecode breaker progress bookkeeping on the real ledger > a FAILED verification is not progress and does not reset the breaker
  FAIL  tests/hooks/executionLedger.test.js > vibecode breaker progress bookkeeping on the real ledger > a read-only receipt is not verifiable progress and does not reset the breaker
  AssertionError: expected undefined to be 1 // Object.is equality
    ❯ tests/hooks/executionLedger.test.js:283:42
        281|     await recordEdit('src/a.js');
        282|     await bumpContinuation();
        283|     expect(readLedger().noProgressCount).toBe(1);
   Test Files  1 failed (1)
        Tests  11 failed | 7 passed (18)
  FAIL  tests/hooks/executionLedgerCli.test.js > vibecode liveness circuit breaker (CLI end to end) > an evidence-free vibecode loop gets the final notice, then a loud capped release
  AssertionError: expected undefined to contain 'no new verifiable progress'
    ❯ tests/hooks/executionLedgerCli.test.js:2056:36
  FAIL  tests/hooks/executionLedgerCli.test.js > vibecode liveness circuit breaker (CLI end to end) > genuine write progress between stops keeps the breaker at zero
  AssertionError: expected undefined to be +0 // Object.is equality
    ❯ tests/hooks/executionLedgerCli.test.js:2088:36
   Test Files  1 failed (1)
        Tests  2 failed | 75 passed (77)
  ```
  RED note: the 7 immediately-passing tests are the compatibility row (ordinary MAX_CONTINUATIONS=6 behavior) — they pin pre-existing behavior and are expected green before the fix. One RED test was itself wrong on first GREEN run: the replay test recorded a NEW successful verification command, which is genuinely new evidence (reset to 0 was correct); the test was fixed to replay only already-banked evidence, then implementation held.
- Verification Output (pasted):
  ```
  $ yarn vitest run tests/hooks/executionLedgerCli.test.js tests/hooks/completionGateWrapper.test.js
   ✓ vibecode liveness circuit breaker (CLI end to end) > an evidence-free vibecode loop gets the final notice, then a loud capped release 631ms
   Test Files  2 passed (2)
        Tests  81 passed (81)
     Start at  11:27:49
     Duration  4.73s

  $ yarn vitest run tests/consistency/templateParity.test.js tests/hooks/ompHookBridge.test.js tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedger.test.js
   Test Files  4 passed (4)
        Tests  98 passed (98)
     Start at  11:27:59
     Duration  3.93s
  ```
  (targeted widening beyond §Verification Commands: templateParity needs the worktree live mirrors, ompHookBridge imports the changed module through the live mirror, executionLedgerConcurrency shares the ledger journal protocol)
- Status: PASS
- Note: Design recorded in §Discussion (no-progress digest over distinct successful write files + distinct successful verification commands; reads excluded so a read loop is never an infinite escape; breaker state carried within the same promptKey; ceiling 20 with the ordinary cap's two-phase final-notice → loud capped release; never fabricates completion — every release names the missing evidence). Untouched: install-pipeline sources, src/index/, INDEX.md. Known unrelated red on main: tests/integration/installPipeline.test.js (parallel fix), not run here per instructions.

## Reviewer Verdict

VERDICT: critical_block
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical:
    - templates/.claude/ukit/runtime/execution-ledger.mjs:481 — progressDigest hashes only the sliding 24-receipt window (appendReceipt :471 evicts by recency), so REPLAYED evidence re-enters the set and moves the digest with zero new progress: a stuck vibecode loop rewriting the same >=25 targets in rotation changed the digest on every continuation and VIBECODE_NO_PROGRESS_CAP=20 never fired — reproduced against the real module (325 continuations, noProgressCount pinned at 0, gate still continue=true). This contradicts the module's own invariant (:477-479 "rewriting the same file is a replay — hash unchanged, breaker keeps climbing") and defeats acceptance criterion 1 / H18's absolute liveness escape. Fix: digest cumulative banked evidence (monotone per-target counters or a dedicated evidence set decoupled from MAX_RECEIPTS recency) and add a rotation regression test (rewrite >MAX_RECEIPTS distinct targets across continuations -> breaker still fires).
  important:
    - templates/.claude/ukit/runtime/execution-ledger.mjs:481 — read-only churn drives the same eviction: after 24 banked writes, 24 Reads each changed the digest with no verifiable progress (reproduced: counter held 0 through those continuations, then climbed to 36) — bounded (~MAX_RECEIPTS free continuations), but "reads are deliberately excluded" (:479-480) only holds while the window is not rotating; the same fix covers it.
  minor:
    - tests/hooks/executionLedger.test.js:310 — the read-only test issues a single Read and never exercises eviction; add read-churn and rotation regressions alongside the fix.
    - templates/.claude/ukit/runtime/execution-ledger.mjs:1287 — `notified` is shared between the ordinary cap and the vibecode breaker, so a mid-request autonomyLevel flip can skip one notice phase (release stays loud and capped; edge-only).
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Verified good: progress detection resets the counter (:893-899), evidence-free and same-evidence loops stay bounded and release two-phase loud without fabricating completion, ordinary MAX_CONTINUATIONS=6 unchanged, live mirror byte-identical, RED_OUTPUT is real assertion output, §Verification Commands 81/81 fresh PASS. Long edit-test-fix cycles on one file with one command DO count as no-progress and trip at 20 — that is the documented design tradeoff, acceptable since release is loud.

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: reverting only templates/.claude/ukit/runtime/execution-ledger.mjs to the pre-fix base (ebb846b) while keeping the new rotation regression fails:
  × a rotating replay loop across more than MAX_RECEIPTS targets still trips the breaker
    Expected: "no new verifiable progress"
    Received: "UKit completion gate: missing verification-evidence. ... continuous (vibecode) execution is active: keep working ..."
    at tests/hooks/executionLedgerCli.test.js:2130:34 — the breaker never fired on a >MAX_RECEIPTS rotation before the monotone bank.
  (1 failed | 77 skipped after revert; passes with the fix restored.)
SUMMARY: Replaced the sliding-window progressDigest with a monotone verifiable-progress BANK decoupled from MAX_RECEIPTS recency (BANK_FIELDS = {write: bankedWrites, verification: bankedVerifications}; bankedEvidenceTarget keys by distinct successful write file / verification command). Replayed evidence (rotating rewrites beyond the 24-receipt window, or read churn) can no longer move the digest without new progress, so VIBECODE_NO_PROGRESS_CAP=20 fires on the rotating-replay loop. Reads remain excluded. Added rotation regressions at tests/hooks/executionLedger.test.js (real ledger under rotating replay) and tests/hooks/executionLedgerCli.test.js:2095 (CLI end-to-end).
VERIFICATION_OUTPUT: yarn vitest run tests/hooks/executionLedgerCli.test.js tests/hooks/executionLedger.test.js → Test Files 2 passed (2), Tests 99 passed (99), Duration 6.78s; the two rotation regressions pass. Ledger syntax check OK. Template mirror edited; live mirror synced.
Status: PASS
Note: fix is in templates/ (shipped source) + tests; live .claude mirror synced. The prior agent run was interrupted by transient gateway 502/503 errors before it appended this report; task-file content above is the executor's own copy-back of the code fix that verified green in the worktree.

## Reviewer Verdict (round 2)

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/ukit/runtime/execution-ledger.mjs:581 — round-1 minor still open: `notified` is shared between the ordinary cap and the vibecode breaker, so a mid-request autonomyLevel flip can skip one notice phase (release stays loud and capped; edge-only). Acceptable to ship; consider splitting per-gate notify flags later.
    - templates/.claude/ukit/runtime/execution-ledger.mjs:503-511 — `seedBankFromReceipts` under-seeds a pre-fix ledger whose receipts already rotated past MAX_RECEIPTS, so a once-evicted target could mint progress once on first replay after upgrade. Bounded, upgrade-in-flight only, and errs toward liveness; no action needed.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Re-ran §Verification Commands on current main: 83/83 PASS (executionLedgerCli 78 + completionGateWrapper 5); plus executionLedger.test.js 21/21 and templateParity 2/2 PASS; live .claude mirror byte-identical to templates/. Critical fix verified: digest now hashes the monotone bank (bankedWrites/bankedVerifications, sha256 keys, never evicted) — the rotating-replay and read-churn regressions prove VIBECODE_NO_PROGRESS_CAP=20 fires with the two-phase loud release naming missing evidence, never fabricating completion. Important fix verified: reads bank nothing and churning them cannot move the digest. Bank carry is correctly promptKey-gated in carriedEvidenceLedger (genuinely new prompt returns fresh with empty banks); journaled receipts bank through applyReceiptToLedger; migration seeds legacy ledgers from their receipt window. All round-1 critical/important findings addressed.
