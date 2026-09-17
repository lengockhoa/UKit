# TASK-015 — Remove synchronous work from hot hook deadlines

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H02,H05,H21

## Goal
Make hook self-deadlines enforceable by removing `execFileSync`, blocking `Atomics.wait`, and synchronous hot-path filesystem calls from deadline-scoped Node code.

## Target Files
- `.claude/hooks/vision-router.sh`, template mirror — async extractor spawn with abort.
- `.claude/hooks/verification-guard.sh`, template mirror — async lock backoff.
- `tests/handoff/cycle10/vision-router-hint.test.mjs`, `tests/hooks/autoPermissionHooks.test.js` — regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | extractor sleeps beyond 3 s | hook exits by self-deadline and child is cancelled |
| regression | verification lock contended | event loop stays live; deadline fires |
| happy | fast extractor/lock | existing routing/verification behavior preserved |
| edge | extractor malformed output | visible bounded diagnostic, exit 0 |
| edge | abort races child exit | one cleanup/result path; no unhandled rejection |

## Test Files
- `tests/handoff/cycle10/vision-router-hint.test.mjs`
- `tests/hooks/autoPermissionHooks.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/autoPermissionHooks.test.js tests/consistency/hookWatchdogCoverage.test.js
node tests/handoff/cycle10/vision-router-hint.test.mjs
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No `execFileSync` or `Atomics.wait` in these hook paths.
- [ ] 3 s deadline can preempt every awaited operation.
- [ ] All spawned processes are cleaned up.

## Dependencies
- TASK-014

## Interfaces
- Consumes: hook payload through TASK-014 transport.
- Produces: abortable async child/lock operations bounded by `UKIT_HOOK_DEADLINE_MS`.

## Discussion
This task must not change vision routing policy or verification authorization semantics.

## Progress
- 2026-09-17T07:56:58+0700 · milestone: red-tests-written · last-green: RED confirmed on old code — vr check15 took 6059ms vs 3s deadline (spawnSync ETIMEDOUT), vr check16 diagnostic lacks bounded excerpt, watchdog scan found execFileSync, contended-lock test 5054ms > 4500ms bound · files: tests/handoff/cycle10/vision-router-hint.test.mjs, tests/hooks/autoPermissionHooks.test.js, tests/consistency/hookWatchdogCoverage.test.js · drift: none
- 2026-09-17T07:59:40+0700 · milestone: async-deadlines-green · last-green: vitest 35/35 (autoPermissionHooks 32 + hookWatchdogCoverage 3; contended lock exits 3048ms < 3s deadline), vision-router-hint 18/18 ok incl. new checks 15-18 · files: templates/.claude/hooks/vision-router.sh, templates/.claude/hooks/verification-guard.sh, .claude/hooks/vision-router.sh, .claude/hooks/verification-guard.sh, tests/handoff/cycle10/vision-router-hint.test.mjs, tests/hooks/autoPermissionHooks.test.js, tests/consistency/hookWatchdogCoverage.test.js · drift: .claude/hooks/*.sh mirrors are the task-mandated live copies of the templates (cp), gitignored
- 2026-09-17T08:01:00+0700 · milestone: adjacent-regressions-green · last-green: cycle4 vision-hook.test.mjs all ok; stateConcurrencySweep 2/2 · files: (no new changes) · drift: none
- 2026-09-17T16:47:00+0700 · milestone: red-task-015 · last-green: none · files: tests/consistency/hookWatchdogCoverage.test.js, tests/handoff/cycle10/vision-router-hint.test.mjs, tests/hooks/autoPermissionHooks.test.js, tests/hooks/fixtures/slow-sync-fs-preload.cjs · drift: none
- 2026-09-17T16:51:55+0700 · milestone: green-task-015 · last-green: required Vitest 40/40 and vision-router-hint 20/20 pass; live/template target mirrors byte-identical; hot-hook sync-fs scan clean · files: templates/.claude/hooks/vision-router.sh, templates/.claude/hooks/verification-guard.sh, tests/consistency/hookWatchdogCoverage.test.js, tests/handoff/cycle10/vision-router-hint.test.mjs, tests/hooks/autoPermissionHooks.test.js, tests/hooks/fixtures/slow-sync-fs-preload.cjs · drift: none

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -

RED_OUTPUT: (old implementation, new tests only)
```
FAIL - 15 (TASK-015): extractor sleeping past the 3s self-deadline is cancelled; hook exits 0 in time
AssertionError [ERR_ASSERTION]: hook must exit by its 3s self-deadline (took 6059ms); stderr=vision-router: extractor call skipped (spawnSync node ETIMEDOUT)

FAIL - 16 (TASK-015): malformed extractor output -> bounded visible diagnostic, still exit 0
AssertionError [ERR_ASSERTION]: diagnostic must surface a bounded excerpt of the malformed output; stderr=vision-router: extractor call skipped (Unexpected end of JSON input)

× hot-hook deadline hygiene (TASK-015) > keeps execFileSync and blocking Atomics.wait out of the deadline-scoped hot hooks
→ vision-router.sh: execFileSync blocks the event loop so the self-deadline can never fire — use async spawn with an abort: expected '#!/bin/bash\n# UserPromptSubmit hook:…' not to match /execFileSync/

× verification-guard hook > keeps the event loop live under a contended lock so the self-deadline still fires 5072ms
→ expected 5054 to be less than 4500
× verification-guard hook > still fail-opens by persisting the attempt after the 5s lock wait bound 5058ms
→ Test timed out in 5000ms.
Test Files  2 failed (2) | Tests  3 failed | 32 passed (35)

2 test(s) failed.  [vision-router-hint.test.mjs; checks 17/18 pass on old code by design — they pin single-settle/no-unhandled-rejection semantics that only exist post-change]
```

Verification Output:
```
$ yarn vitest run tests/hooks/autoPermissionHooks.test.js tests/consistency/hookWatchdogCoverage.test.js
 ✓ tests/consistency/hookWatchdogCoverage.test.js (3 tests) 8ms
 ✓ tests/hooks/autoPermissionHooks.test.js (32 tests) 20176ms
   ✓ verification-guard hook > allows the routed targeted primary command immediately and records progress 364ms
   ✓ verification-guard hook > keeps the event loop live under a contended lock so the self-deadline still fires 3048ms
   ✓ verification-guard hook > takes over a stale lock owned by a dead process and still persists the attempt
   ✓ verification-guard hook > still fail-opens by persisting the attempt after the 5s lock wait bound 5061ms
 Test Files  2 passed (2)
      Tests  35 passed (35)
Done in 21.09s.

$ node tests/handoff/cycle10/vision-router-hint.test.mjs
  ok - 1 (D-1) … ok - 14 (native-first)  [all pre-existing checks]
  ok - 15 (TASK-015): extractor sleeping past the 3s self-deadline is cancelled; hook exits 0 in time
  ok - 16 (TASK-015): malformed extractor output -> bounded visible diagnostic, still exit 0
  ok - 17 (TASK-015): child exiting before the abort window yields one clean result, no unhandled rejection
  ok - 18 (TASK-015): abort firing as the child exits is settled exactly once, exit 0
  ok - 10 (mirror): template and installed hook are byte-identical
vision-router-hint OK

Adjacent (not in task commands, targeted insurance): tests/handoff/cycle4/vision-hook.test.mjs → "vision-hook OK"; tests/hooks/stateConcurrencySweep.test.js → 2 passed (2)
```

Status: PASS
Note: Acceptance criteria met — no execFileSync/Atomics.wait tokens remain in either hook (incl. comments); extractor abort timer fires at deadline−500ms (min 250ms floor) with SIGKILL, unref'd, plus a process-exit child reaper; verification-guard lock polls via awaited setTimeout backoff preserving mkdir-lock protocol, stale/dead-owner takeover, and the 5s fail-open bound, with persistAttempt awaited at all three call sites inside an async IIFE ending in a catch → bounded stderr + exit 0. Vision routing policy and verification authorization semantics unchanged. Worktree lacked the gitignored .claude/ runtime (extract-image.mjs, unic-gateway.mjs, live hook mirrors); seeded from the main checkout's identical files (verified byte-identical mirrors pre-copy) — gitignored, no git impact. No git hooks configured in this repo.

## Reviewer Verdict

VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important:
    - templates/.claude/hooks/vision-router.sh:65-66,174,242 — the deadline-scoped Node path still calls `fs.readFileSync`/`fs.existsSync`; a stalled filesystem or many prompt-derived local-path matches blocks the event loop, so the 3 s self-deadline cannot preempt it. Replace hot-path filesystem probes/reads with async, deadline-aware operations.
    - templates/.claude/hooks/verification-guard.sh:38-57,305-322,382-408 — state reads and the progress-file mutation still use synchronous filesystem calls (`readFileSync`, `mkdirSync`, `writeFileSync`, `renameSync`, `rmSync`). A blocked project filesystem makes the 3 s watchdog un-fireable, reintroducing the C19 hang class; make these operations asynchronous before claiming the deadline covers the whole hook.
  minor: none
NEXT_STATUS_FOR_INDEX: pending_review

## Executor Report (fix round 1)
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
SUMMARY: Converted all deadline-scoped filesystem reads, probes, lock persistence, and atomic progress writes in the vision-router and verification-guard hot paths to awaited fs.promises operations. Added deterministic stalled-filesystem regressions and synchronized the ignored live mirrors while preserving TASK-014 staging, extractor cleanup, lock protocol, authorization semantics, and fail-open behavior.
TEST_PLAN_FOLLOWED: task §4 / inline — existing task Test Cases plus reviewer-requested synchronous-filesystem deadline regressions.
FILES_CHANGED:
  - templates/.claude/hooks/vision-router.sh: replaced synchronous input, gateway, candidate-path, and extractor filesystem calls with awaited async operations.
  - templates/.claude/hooks/verification-guard.sh: replaced synchronous reads, lock-module probing, atomic progress persistence, and advisory output writes with async-safe operations.
  - tests/consistency/hookWatchdogCoverage.test.js: added live synchronous-filesystem hygiene scanning for both hot hooks.
  - tests/handoff/cycle10/vision-router-hint.test.mjs: added stalled payload and project-path/gateway deadline regressions.
  - tests/hooks/autoPermissionHooks.test.js: added stalled state/progress filesystem regressions and fixture self-check.
  - tests/hooks/fixtures/slow-sync-fs-preload.cjs: added deterministic synchronous-filesystem stall fixture.
TESTS_ADDED:
  - tests/consistency/hookWatchdogCoverage.test.js: hot-hook synchronous-fs hygiene and scanner self-check.
  - tests/handoff/cycle10/vision-router-hint.test.mjs: checks 19-20 for stalled payload and project-path/gateway operations.
  - tests/hooks/autoPermissionHooks.test.js: preload self-check plus stalled state-read and progress-mutation deadline tests.
VERIFICATION:
  command: yarn vitest run tests/hooks/autoPermissionHooks.test.js tests/consistency/hookWatchdogCoverage.test.js
  result: 40 pass / 0 fail (exit code 0)
  output_excerpt: |
    Test Files  2 passed (2)
    Tests  40 passed (40)
    Done in 13.60s.
  command: node tests/handoff/cycle10/vision-router-hint.test.mjs
  result: 20 pass / 0 fail (exit code 0)
  output_excerpt: |
    ok - 19 (TASK-015 fix): stalled payload read cannot outlive the self-deadline
    ok - 20 (TASK-015 fix): stalled path probes / gateway checks cannot outlive the self-deadline
    ok - 10 (mirror): template and installed hook are byte-identical
    vision-router-hint OK
ISSUES: none
HANDOFF_TO_REVIEWER: yes — fresh required verification passes and handoff.reviewer.enabled=true; reviewer model must differ from bao-sonnet.
NEXT: set TASK-015 to pending_review; reviewer should rerun both Verification Commands and inspect the async filesystem/deadline and test-harness changes.

## Prior Executor Report Status
STATUS: PASS
NOTE: This fix-round report supersedes the prior changes_requested report for the reviewer handoff.


## Reviewer Verdict (round 2)

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS (fresh on main @ 09727f9 — vitest 40/40 in 13.1s incl. stalled state-read + stalled progress-mutation deadline regressions; vision-router-hint 20/20 incl. checks 19-20)
FINDINGS:
  critical: none
  important: none — both round-1 items resolved. vision-router.sh now awaits fs.promises for payload read, gateway/candidate/extractor probes (readTextSafe, fs.access); verification-guard.sh awaits readJson/writeJsonAtomic/persistAttempt and fs.access in loadLockModule. Fresh sync-token scan of both live hooks: zero matches for readFileSync/writeFileSync/existsSync/mkdirSync/renameSync/rmSync/statSync/accessSync/writeSync/execFileSync/spawnSync/Atomics.wait. Live .claude/hooks mirrors verified byte-identical to templates. New deterministic stall fixture (slow-sync-fs-preload.cjs, project-path-scoped, loader-excluded) proves the unref'd self-deadline fires while project-fs calls are stalled.
  minor:
    - templates/.claude/hooks/verification-guard.sh:324 — advise() now uses process.stdout.write immediately before process.exit(0); on a piped stdout Node does not guarantee the pending write flushes, so an advisory could theoretically be truncated (the fs.writeSync(1,...) it replaced could not). Tiny payload + passing tests make this low-impact; safe follow-up: process.exitCode = 0 + return, or write-then-exit on 'drain'.
NEXT_STATUS_FOR_INDEX: done
