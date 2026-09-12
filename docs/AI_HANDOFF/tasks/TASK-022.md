# TASK-022 — execution-ledger: never release a routed stop silently (block bounded, then loud release)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (contract), §4 (T22 rows)

## Goal

Close every remaining silent-release path in the completion gate CLI so that every
`--evaluate-stop` of a routed session ends in exactly one of: (a) `{"decision":"block","reason"}`
bounded by the existing `MAX_CONTINUATIONS` cap / visible verification-loop blocker, or
(b) a loud `{"systemMessage":…}` telling the user the session stopped early and how to resume.
Also make the malformed-stdin crash path bounded-block instead of exiting silently.

## Target Files

- `templates/.claude/ukit/runtime/execution-ledger.mjs` — the fix: final `else` on the
  `:948-957` dispatch; `notify:true` on the invisible-blocker return (`:730`) and the
  empty-evidence return (`:732-734`); crash-bounded `--evaluate-stop` (dispatch flag before
  stdin parse; crash counter under `.ukit/storage/cache/exec-ledger/`; hard-coded threshold
  const; clean evaluate resets it; counter-write failure fails safe to block).
- `.claude/ukit/runtime/execution-ledger.mjs` — gitignored live twin, byte-identical copy after
  the template edit (C14 TASK-020 precedent).
- `tests/hooks/executionLedgerCli.test.js` — extend with the Test Cases below (reuse the
  existing symlinked-root fixtures: `runLedger`, `ROUTE_STATE`, temp-root copies incl.
  `token-utils.mjs`).

No other file may change (wave-1 exclusivity with TASK-023).

## Progress

<!--
Append: <ISO-8601 local> · milestone: <name> · last-green: <suite N/N> · files: <paths> · drift: none|<reason>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `--evaluate-stop with an invisible blocker emits a loud release instead of silence` | stdout parses to JSON: `decision` undefined, `systemMessage` contains the blocker detail. RED today (stdout empty) | route state sessionId-bound; ledger file seeded with `blocker:{kind:'permission-denied', detail:'write denied'}` (`visible` absent) |
| 2 | regression | `--evaluate-stop with no completionEvidence on the route ends loud instead of silent` | stdout JSON `systemMessage` contains "no completion evidence" (or equivalent) + resume hint. RED today | route state with `routeSummary.executionMode:'local-fix'` and `executionContract:{}` (no `completionEvidence`) |
| 3 | regression | `malformed stdin blocks with the crash reason instead of exiting silently` | stdin `'not-json{'` → exit 0, stdout JSON `decision:"block"`, reason contains the parse error. RED today (no stdout, exit 1) | symlinked-root fixture; no route state needed |
| 4 | edge-boundary | `crash counter bounds the crash blocks, then releases loud; a clean evaluate resets it` | crashes 1..(threshold−1) → `decision:"block"`; crash at threshold → `decision` undefined, `systemMessage` contains the crash detail + "ukit install"; then a valid evaluate-stop run, then a malformed one → blocks again | same fixture; counter file under `.ukit/storage/cache/exec-ledger/` grows/resets |
| 5 | edge-malformed | `a clean stop with all evidence stays silent` | route with write+verification receipts recorded → stdout empty (pins no over-blocking) | existing pattern: two `--record` calls then `--evaluate-stop` |
| 6 | regression | `lost route state with ledger activity still ends loud (pin C14 behavior)` | `systemMessage` matches /route state .* lost/i; `decision` undefined | existing test `'--evaluate-stop reports lost route state...'` stays green |
| 7 | regression | `session_id mismatch releases loud, not silent` | ledger has activity, route state owned by another session → stdout JSON `systemMessage` non-empty (exercises `readRouteState` null → `:933` path) | ledger seeded with receipts; route state `sessionId:'other'`; stop payload `session_id:'mine'` |

Threshold value: mirror `MAX_CONTINUATIONS` style as a module const (suggest `MAX_GATE_CRASHES = 3`);
tests must derive the boundary from behavior (crash-loop until the message changes), not import it.

## Test Files

- `tests/hooks/executionLedgerCli.test.js` — all cases above (vitest, same describe tree).

## Verification Commands

```bash
yarn vitest run tests/hooks/executionLedgerCli.test.js
diff templates/.claude/ukit/runtime/execution-ledger.mjs .claude/ukit/runtime/execution-ledger.mjs
```

No lint/typecheck script exists in this repo (checked package.json `scripts`) — N/A. Wave
boundary net (`yarn test`) runs at wave end, not per task.

## Acceptance Criteria

- [ ] All 7 cases PASS fresh; the 4 regression cases were pasted RED before the fix.
- [ ] Dispatch contract: the all-evidence-satisfied result is marked (`complete`) and emits
      nothing BEFORE the final `else`; the final `else` emits a loud `systemMessage`; no return
      path other than silent success reaches the dispatch end without `capped`, `notify`, or
      `complete`.
- [ ] Existing suite in the file stays green (no over-blocking: clean-stop and capped-release tests unchanged).
- [ ] Live twin `.claude/ukit/runtime/execution-ledger.mjs` byte-identical to the template (`diff` empty).
- [ ] No new config knob, no new npm dependency; crash threshold is a module const.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: existing exports of `execution-ledger.mjs` — `evaluateCompletion({state, ledger})`
  (unchanged signature; only return shape gains `notify:true` on two paths), `readRouteState`,
  `readExecutionLedger`, `recordExecutionReceipt`; existing ledger dir
  `.ukit/storage/cache/exec-ledger/`.
- Produces: CLI stdout contract — every stop evaluation with unmet evidence or a crash writes
  exactly one JSON line (`{"decision":"block","reason":string}` or `{"systemMessage":string}`);
  a complete stop (route present, all completion evidence satisfied) writes NOTHING (silent
  success — recognized before the final `else` via a `complete` marker on the
  all-evidence-satisfied result); crash counter file
  `.ukit/storage/cache/exec-ledger/gate-crash-counter.json` (`{count:number, updatedAt:number}`).
  TASK-025's CHANGELOG wording relies on this contract; no code consumer.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Design decisions to carry into review: (1) invisible blocker + empty evidence release **loud**
(not block) — blocking would self-sustain loops for permission stops and reason-less routes;
(2) crash counter lives per project root because session_id is unavailable when stdin is
malformed; counter-write failure fails SAFE (block) so even an I/O-broken gate is never silent;
(3) `--record` keeps its stderr fail-open — a lost receipt is re-minted by the next tool call.
Note: `token-utils.mjs` withFileLock fail-open is out of scope (PLAN §2); the crash counter
tolerates a contended lock by failing safe.

(chưa có comment khác)

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. Phase 4 reviewer append `## Reviewer Verdict` bên dưới. -->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:handoff-executor

SUMMARY: Closed every silent-release path in the execution-ledger `--evaluate-stop` CLI: invisible-blocker and empty-evidence returns now go loud (`notify:true`), the all-evidence-satisfied return is marked `complete:true` and recognized before a loud final `else` that catches every remaining shape, and malformed stdin is dispatched before parse, crash-bounded by `MAX_GATE_CRASHES = 3` with a loud release at/after the threshold and a reset on a successful evaluate. Live twin copied byte-identical.

TEST_PLAN_FOLLOWED: task §Test Cases (all 7; TDD RED captured before the fix).

FILES_CHANGED:
- `templates/.claude/ukit/runtime/execution-ledger.mjs`: added `MAX_GATE_CRASHES=3` const; `crashCounterPath()`; invisible-blocker return `notify:true`; `!state`/no-routeSummary silent-success guard; empty-evidence return loud with resume hint; all-evidence-satisfied return gains `complete:true`; new `handleEvaluateCrash`/`resetGateCrashCounter`/`runEvaluateStop`; `main()` dispatches `--evaluate-stop` before stdin parse; final loud `else` fallback.
- `tests/hooks/executionLedgerCli.test.js`: new `C15 never-silent evaluated stop` describe (cases 1-5 + session_id-mismatch case 7); updated the pre-existing vibecode-invisible-blocker unit expectation at the old line 320 from `notify:false` to `notify:true` per this task's contract.
- `.claude/ukit/runtime/execution-ledger.mjs` (gitignored live twin): byte-identical copy of the template.

TESTS_ADDED:
- `tests/hooks/executionLedgerCli.test.js`:
  - `--evaluate-stop with an invisible blocker emits a loud release instead of silence`
  - `--evaluate-stop with no completionEvidence on the route ends loud instead of silent`
  - `malformed stdin blocks with the crash reason instead of exiting silently`
  - `crash counter bounds the crash blocks, then releases loud; a clean evaluate resets it`
  - `a clean stop with all evidence stays silent`
  - `session_id mismatch releases loud, not silent`
  - (case 6, lost route state, is the pre-existing `--evaluate-stop reports lost route state instead of ending silently`, kept green)

VERIFICATION:
  commands:
    - `yarn vitest run tests/hooks/executionLedgerCli.test.js` — the worktree has no `node_modules`, so `yarn vitest` resolves nothing; ran the main tree's binary as `/Volumes/.../UKit/node_modules/.bin/vitest run tests/hooks/executionLedgerCli.test.js` with cwd = the worktree (same vitest 2.1.9 + same config).
    - `diff templates/.claude/ukit/runtime/execution-ledger.mjs .claude/ukit/runtime/execution-ledger.mjs`
    - `node --check` on template + twin
  result: 75 pass / 0 fail, exit 0; diff empty; syntax OK.

RED_OUTPUT (before the fix, worktree vitest, cases 1-4):
```
 × C15 never-silent evaluated stop > --evaluate-stop with an invisible blocker emits a loud release instead of silence 40ms
   → Unexpected end of JSON input
 × C15 never-silent evaluated stop > --evaluate-stop with no completionEvidence on the route ends loud instead of silent 32ms
   → Unexpected end of JSON input
 × C15 never-silent evaluated stop > malformed stdin blocks with the crash reason instead of exiting silently 31ms
   → expected 1 to be +0 // Object.is equality
 × C15 never-silent evaluated stop > crash counter bounds the crash blocks, then releases loud; a clean evaluate resets it 30ms
   → expected 1 to be +0 // Object.is equality
 Tests  4 failed | 71 passed (75)
```
(Failures 1-2: stdout empty, same as the plan's "RED today: stdout empty". Failures 3-4: `spawnSync` exit 1, no stdout — the `.catch` crash path.)

GREEN (after the fix):
```
 ✓ tests/hooks/executionLedgerCli.test.js (75 tests) 5327ms
 Test Files  1 passed (1)
      Tests  75 passed (75)
```
`diff` output: empty (`DIFF_EMPTY_OK`). `node --check` both files: `SYNTAX_OK` / `TWIN_SYNTAX_OK`.

ISSUES:
- Cross-task interaction (expected, wave-level): changing the invisible-blocker return to `notify:true` also changes the omp bridge's shared `:615-634` branch, so `tests/hooks/ompHookBridge.test.js` `TASK-004 case 6: a real blocker receipt does not produce a notice` now fails (it pins the OLD silent behavior). That test file is TASK-024's ownership (wave-1 exclusivity forbids editing it here); TASK-024 must update that expectation to the new never-silent contract when it lands. No other ledger consumer regressed.
- Pre-existing, unrelated (verified failing on base with my changes stashed, so not introduced here): `tests/hooks/handoffResumeHook.test.js` mirror-identity case and 4 `tests/integration/packageArtifact.test.js` cases fail in the worktree — those compare against gitignored live twins/packed artifacts that the worktree does not contain.
- Worktree has no `node_modules`; per-task verification ran via the main tree's vitest binary from the worktree cwd.

HANDOFF_TO_REVIEWER: yes — task §Acceptance Criteria requires a reviewer verdict; config `handoff.reviewer.enabled` governs.

NEXT: ready for review. Reviewer should confirm the `notify:true` contract change is the intended TASK-024 trigger and verify the crash-counter fail-safe path.

