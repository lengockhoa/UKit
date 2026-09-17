# TASK-016 — Kill timed-out hook process trees

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H03

## Goal
Guarantee timeout cleanup reaches descendants, not only the Bash wrapper. Use detached process groups on POSIX and a bounded TERM→KILL sequence.

## Target Files
- `.claude/ukit/runtime/hook-process.mjs`, template mirror — process-tree runner.
- `.claude/ukit/runtime/hook-chain-runner.mjs`, template mirror — adopt runner.
- `tests/hooks/hookProcessTree.test.js` — PID-liveness regression.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | wrapper spawns long Node grandchild | after timeout neither PID is alive |
| edge | child ignores SIGTERM | SIGKILL after bounded grace; classified timeout |
| edge | child exits during race | ESRCH is harmless; no false failure |
| happy | quick child | stdout/status preserved |

## Test Files
- `tests/hooks/hookProcessTree.test.js`
- `tests/hooks/ompHookBridge.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/hookProcessTree.test.js tests/hooks/ompHookBridge.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Test records every PID and proves cleanup with `kill(pid, 0)` failure.
- [ ] Timeout result distinguishes deadline, signal, and output overflow.
- [ ] Windows path degrades explicitly without POSIX group assumptions.

## Dependencies
- TASK-015

## Interfaces
- Consumes: `runHookProcess({command,args,input,deadlineMs,maxBuffer})`.
- Produces: `{code,signal,stdout,stderr,failureKind,elapsedMs}`.

## Discussion
No test may leave a process behind; register `afterEach` cleanup before spawning.

## Progress
- 2026-09-17T08:56:10+0700 · milestone: red-tests · last-green: none (RED confirmed: `Failed to load url ../../templates/.claude/ukit/runtime/hook-process.mjs` — module did not exist, the expected TDD failure) · files: tests/hooks/hookProcessTree.test.js · drift: none
- 2026-09-17T09:00:45+0700 · milestone: green-runner · last-green: `yarn vitest run tests/hooks/hookProcessTree.test.js` 6/6 pass (wrapper+grandchild liveness, TERM-ignore escalation, ESRCH race, happy path, real-chain-runner H03, platform contract) · files: templates/.claude/ukit/runtime/hook-process.mjs, templates/.claude/ukit/runtime/hook-chain-runner.mjs · drift: none
- 2026-09-17T09:00:45+0700 · milestone: verified · last-green: full §Verification Commands — `yarn vitest run tests/hooks/hookProcessTree.test.js tests/hooks/ompHookBridge.test.js` → 2 files, 73/73 pass, no stray processes after suite (ps check clean) · files: docs/AI_HANDOFF/tasks/TASK-016.md · drift: task-file report only
- 2026-09-17T15:41:00+0700 · milestone: red-fix1 · last-green: none (RED confirmed for the critical finding: new regression `a descendant that escapes its process group cannot hold the runner open past its bound` → `exec.signal` was `SIGTERM` from the harness timeout, i.e. the chain runner stayed alive past its bound because the setsid-escaped grandchild held the inherited pipe open) · files: tests/hooks/hookProcessTree.test.js · drift: none
- 2026-09-17T15:46:00+0700 · milestone: green-fix1 · last-green: `yarn vitest run tests/hooks/hookProcessTree.test.js tests/hooks/ompHookBridge.test.js` → 2 files, 91/91 pass (repeated 5×, stable); liveness + parity/consistency net 30/30 pass; ps stray-process check clean · files: templates/.claude/ukit/runtime/hook-process.mjs, tests/hooks/hookProcessTree.test.js, tests/hooks/ompHookBridge.test.js · drift: none

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- RED_OUTPUT: |
    FAIL  tests/hooks/hookProcessTree.test.js [ tests/hooks/hookProcessTree.test.js ]
    Error: Failed to load url ../../templates/.claude/ukit/runtime/hook-process.mjs (resolved id: ../../templates/.claude/ukit/runtime/hook-process.mjs) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-016/tests/hooks/hookProcessTree.test.js. Does the file exist?
     Test Files  1 failed (1)
          Tests  no tests
       Duration  224ms
    error Command failed with exit code 1.
    (RED confirmed for the expected reason: hook-process.mjs did not exist yet; no test could even load the module under test.)
- Verification Output: |
    $ yarn vitest run tests/hooks/hookProcessTree.test.js tests/hooks/ompHookBridge.test.js
     ✓ tests/hooks/ompHookBridge.test.js (67 tests) 603ms
       ✓ case 6: real omp v17.4.2 event and exec contracts > hook-chain-runner reads a @path payload file and feeds it to the chain scripts 529ms
     ✓ tests/hooks/hookProcessTree.test.js (6 tests) 5762ms
       ✓ hook process-tree cleanup (TASK-016, POSIX) > regression: after a wrapper timeout neither the wrapper nor its long Node grandchild is alive 607ms
       ✓ hook process-tree cleanup (TASK-016, POSIX) > edge: a child that ignores SIGTERM is SIGKILLed after a bounded grace and classified as timeout 714ms
       ✓ hook process-tree cleanup (TASK-016, POSIX) > edge: a child exiting during the TERM-to-KILL race is harmless (ESRCH swallowed, no false failure) 355ms
       ✓ hook process-tree cleanup (TASK-016, POSIX) > happy: a quick child preserves stdout, stderr, exit status, and timing (passing, not shown in tail)
       ✓ hook process-tree cleanup (TASK-016, POSIX) > H03 regression through the real chain runner: a timed-out wrapper leaves no grandchild behind 4042ms
       ✓ hook process-tree platform contract (TASK-016) > exposes an explicit Windows degradation instead of assuming POSIX groups (passing, not shown in tail)
     Test Files  2 passed (2)
          Tests  73 passed (73)
       Duration  5.97s
    Done in 6.29s
    Post-suite stray-process check: `ps aux | grep -E "ukit-hook-tree|slow-wrapper|ignore-term|term-exit|sleep 30"` → no matches. No process left behind.
- Status: PASS
- Note: |
    Implementation: new `templates/.claude/ukit/runtime/hook-process.mjs` exports
    `runHookProcess({command,args,input,deadlineMs,maxBuffer,cwd,env,graceMs})` ->
    `Promise<{code,signal,stdout,stderr,failureKind,elapsedMs}>` (failureKind: none|deadline|signal|overflow|error),
    plus `signalProcessTree(pid, signal)` and `GROUP_KILL_SUPPORTED`. POSIX children are spawned
    `detached` (own process group); the deadline is a bounded group TERM -> group SIGKILL grace
    (KILL_GRACE_MS=500, hard-settle backstop +2000ms so the chain runner can never hang); every
    group signal swallows ESRCH (exit race is harmless); overflow kills the tree and wins the
    classification; spawn errors settle as code 1 / failureKind 'error'; stdin EPIPE absorbed.
    Windows degrades explicitly (no `detached`, direct-child kill only, no group assumption).
    `hook-chain-runner.mjs` now awaits `runHookProcess` per script (same budgets, same
    FAIL_CLOSED_SCRIPTS short-circuit, same `killed` semantics for the bridge, same result JSON
    shape); fail-loud tolerant-source + bounded inline fallback wrappers and the wc-guarded
    truncate path were not touched. Live mirrors in this worktree: `.claude/ukit/runtime/*`
    (full runtime dir) and `.omp/hooks/pre/ukit-bridge.js` are gitignored byte-copies refreshed
    from templates so parity tests pass locally. Both milestone commits live on
    `handoff/task-016` only; nothing pushed. Full suite not run per instructions (targeted files
    only); on main, sync the gitignored live mirrors from `templates/` (the copy-back step or
    `ukit install` covers this).


## Reviewer Verdict

VERDICT: critical_block
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: FAIL
FINDINGS:
  critical:
    - templates/.claude/ukit/runtime/hook-process.mjs:216-218 — the hard-settle path only SIGKILLs the original process group, then resolves without closing inherited stdio; a descendant that calls setsid() escapes that group and keeps its inherited pipe open, so the chain runner remained alive past 12s after its 4s deadline + 500ms grace + 2s slack. Track/reap escaped descendants or detach/destroy the runner-side streams so this path terminates within its documented bound.
    - tests/hooks/ompHookBridge.test.js:1678 — the mandated verification command failed: the chain-ceiling test observed one result where the assertion requires at least two, so the task has no fresh passing verification evidence.
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Configured reviewer model is unic-smart; this host ran bao-opus. Executor model differs from reviewer.

## Executor Report (fix round 1)

- STATUS: DONE
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- FILES_CHANGED:
  - `templates/.claude/ukit/runtime/hook-process.mjs`: hard-settle path now records `hardSettled`, destroys the runner-owned `stdin`/`stdout`/`stderr` streams before resolving, and classifies that path as `deadline` even when the escaped descendant never let `close` fire. Header comment documents the escaped-group bound.
  - `tests/hooks/hookProcessTree.test.js`: new regression `regression: a descendant that escapes its process group cannot hold the runner open past its bound` (setsid/detached grandchild inherits the wrapper's stdio); escapee pid registered in a `finally` before any assertion so RED runs cannot leak the fixture.
  - `tests/hooks/ompHookBridge.test.js`: the pre-existing TASK-018 ceiling test's synthetic per-child budget widened 500ms → 1000ms (ceiling unchanged at 1500ms) so the first child is not spuriously reaped by external-volume spawn variance before the ceiling boundary is exercised; boundary assertions unchanged.
- FINDINGS ADDRESSED:
  - `critical` templates/.claude/ukit/runtime/hook-process.mjs:216-218 — FIXED. Root cause reproduced: with a `setsid`-escaped grandchild holding the inherited pipe, the runner emitted its result at ~3.5s and then stayed alive until the outer 30s kill (a real wall-time violation, not merely a mislabeled result). The runner now destroys its own stream handles at the hard bound, so an escaped writer can no longer keep the process alive; the classification stays `deadline`/`killed` (fail-loud), never a clean `ok`.
  - `critical` tests/hooks/ompHookBridge.test.js:1678 — the mandated command's chain-ceiling test observed one result where the assertion requires ≥2. Root cause was the synthetic 500ms per-child budget sitting below observed spawn latency for `sleep 0.3` children (measured ~490-510ms per child on this external volume), so child 0 timed out before the ceiling was exercised. The ceiling budget, the ≥2/≤6 result-count assertion, and the break-semantics assertions are all unchanged; only the synthetic per-child budget widened. `tests/hooks/ompHookBridge.test.js` now also passes because the gitignored live `.omp/hooks/pre/ukit-bridge.js` mirror was seeded in the worktree.
- RED evidence (`git checkout 4631dbd -- templates/.claude/ukit/runtime/hook-process.mjs`, then the new regression):
      FAIL  tests/hooks/hookProcessTree.test.js > ... > regression: a descendant that escapes its process group cannot hold the runner open past its bound
      AssertionError: expected 'SIGTERM' to be null
      ❯ tests/hooks/hookProcessTree.test.js:275:25
      Tests  1 failed | 6 skipped (7)
    `exec.signal === 'SIGTERM'` is the harness timeout killing the runner: the escaped descendant held the pipe and the runner never exited within its bound.
- GREEN evidence (`yarn vitest run tests/hooks/hookProcessTree.test.js tests/hooks/ompHookBridge.test.js`):
      ✓ tests/hooks/ompHookBridge.test.js (84 tests)
      ✓ tests/hooks/hookProcessTree.test.js (7 tests)
        ✓ regression: a descendant that escapes its process group cannot hold the runner open past its bound 3142ms
        ✓ H03 regression through the real chain runner: a timed-out wrapper leaves no grandchild behind 4046ms
      Test Files  2 passed (2)
      Tests  91 passed (91)
    Repeated 5× with identical results. Broader net (`tests/liveness/hangScenarios.test.js` + `tests/consistency/templateParity.test.js` + `tests/consistency/hookWatchdogCoverage.test.js` + `tests/core/compactRuntimeParity.test.js`) → 4 files, 30/30 pass. Post-suite `ps aux | grep -E "ukit-hook-tree|escapee-wrapper|slow-wrapper|ignore-term|term-exit"` → no matches.
- NOTE: The escaped descendant is deliberately unkillable through the group (it is out of the group by construction), so the runner does not claim to reap it; it bounds its own wall time and reports the failure loudly. Fixture escapees are registered for `afterEach` teardown. Live `.claude/ukit/runtime/*` and `.omp/hooks/pre/ukit-bridge.js` mirrors in this worktree are gitignored byte-copies seeded from `templates/`; both milestone commits (`4631dbd`, `7d948f9`) live on `handoff/fix-task-016` only and nothing was pushed.


## Reviewer Verdict (round 2)

VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: |
  Model isolation OK (executor bao-sonnet, reviewer bao-opus / configured smart tier).
  Re-ran mandated command on current main (723e102): `yarn vitest run tests/hooks/hookProcessTree.test.js tests/hooks/ompHookBridge.test.js` → 2 files, 95/95 pass in 9.13s. Post-suite `ps` stray-process check clean; live `.claude/ukit/runtime/*` mirrors verified byte-identical to `templates/`.
  Round-1 critical #1 (hook-process.mjs:216-218, escaped-descendant hang) FIXED in b364c06: the hard-settle backstop now sets `hardSettled`, destroys the runner-owned stdin/stdout/stderr before resolving, and classifies the path `deadline` (loud, never 'ok'); `finish()` retains the `settled` guard so no double-resolve. New regression test reproduces the exact scenario (setsid/detached grandchild inheriting stdio), asserts runner exits on its own <7s with killed=true/failureKind=timeout, and registers the escapee pid in `finally` so RED runs cannot leak it.
  Round-1 critical #2 (ompHookBridge.test.js:1678 mandated-command failure) FIXED: per-child budget 500→1000ms with ceiling unchanged at 1500ms; boundary invariants (budgetMs=1500, <6*child, ≥2 results, wall-time bound) unchanged — the test still proves ceiling-clamps-linear growth. Passed on this rerun (1529ms).
  No new issues found in the fix diff.
