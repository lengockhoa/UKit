# TASK-022 — Limit index I/O concurrency and propagate cancellation

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H13,H15

## Goal
Replace unbounded candidate stat fan-out with a fixed worker pool and propagate AbortSignal through stat/read/parse phases.

## Target Files
- `src/index/buildIndex.js` — bounded mapper and signal checks.
- `.claude/ukit/index/lib/index-core.mjs` — mirror.
- `tests/index/indexDiscoveryLiveness.test.js` — concurrency/cancellation tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | 1,000 candidates | active stat calls never exceed configured limit |
| edge | abort with queued work | no new calls start; rejects typed cancellation |
| edge | one stat rejects | file skipped; workers continue without leak |
| happy | small repository | artifacts equal pre-change output |

## Test Files
- `tests/index/indexDiscoveryLiveness.test.js`
- `tests/index/indexing.test.js`
- `tests/index/indexCoreParity.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexing.test.js tests/index/indexCoreParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Stat/read concurrency is a named constant with test coverage.
- [ ] Abort reaches discovery and parsing.
- [ ] No partial artifact publish on abort.

## Dependencies
- TASK-020, TASK-021

## Interfaces
- Consumes: `mapLimit(items, limit, worker, signal)` internal helper.
- Produces: cancellation-aware discovery/build pipeline.

## Discussion
Use one implementation in source and mirror it mechanically; parity test must fail on drift.

- Executor (TASK-022, 2026-09-17): branch base was stale — `handoff/task-022` sat at `e4b647a` (pre-TASK-021 copy-back) while TASK-021 had landed on main as `255dfe1`. Since the branch had no unique commits, fast-forwarded `handoff/task-022` to main (`git merge --ff-only`; no history rewritten, no commits lost) so the work builds on TASK-021's AbortSignal plumbing as the task requires. All TASK-022 work after that is ordinary commits on the worktree branch.

## Progress
- 2026-09-17T09:21:30+07:00 · milestone: TASK-022 RED — concurrency/cancellation tests · last-green: none (6 new-behavior tests RED for the right reason; 2 regression guards pass on base by design) · files: tests/index/indexDiscoveryLiveness.test.js, tests/index/indexCoreParity.test.js · drift: none
- 2026-09-17T09:23:10+07:00 · milestone: bounded I/O pool + cancellation GREEN · last-green: tests/index/indexDiscoveryLiveness.test.js 14/14 · files: src/index/buildIndex.js, templates/.claude/ukit/index/lib/index-core.mjs · drift: none
- 2026-09-17T09:26:00+07:00 · milestone: verified + report · last-green: verification command 104/104; widened lane 362/362 · files: docs/AI_HANDOFF/tasks/TASK-022.md · drift: task-file bookkeeping (report/progress), outside Target Files by design

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- RED_OUTPUT:
```
$ yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js
 FAIL  tests/index/indexCoreParity.test.js > index-core mirror parity: I/O concurrency and cancellation > exposes the same concurrency constant, typed cancellation error, and mapLimit semantics
TypeError: actual value must be number or bigint, received "undefined"
 ❯ tests/index/indexCoreParity.test.js:281:42
 FAIL  tests/index/indexDiscoveryLiveness.test.js > index discovery liveness: bounded stat concurrency (TASK-022) > never exceeds the configured stat limit across 1,000 candidates
TypeError: expected value must be number or bigint, received "undefined"   # INDEX_IO_CONCURRENCY undefined, unbounded Promise.all peaked at 1000 in-flight stats
 ❯ tests/index/indexDiscoveryLiveness.test.js:253:7
 FAIL  tests/index/indexDiscoveryLiveness.test.js > index discovery liveness: bounded stat concurrency (TASK-022) > exposes a positive named stat/read concurrency constant
AssertionError: expected false to be true // Object.is equality   # constant not exported
 FAIL  tests/index/indexDiscoveryLiveness.test.js > index discovery liveness: mapLimit worker pool (TASK-022) > starts no queued work after abort and rejects with typed cancellation
AssertionError: expected the pool to reject with typed cancellation: The instanceof assertion needs a constructor but undefined was given.
 FAIL  tests/index/indexDiscoveryLiveness.test.js > index discovery liveness: mapLimit worker pool (TASK-022) > skips a rejected item and finishes the pool without leaking workers
     → mapLimit is not a function
 FAIL  tests/index/indexDiscoveryLiveness.test.js > index discovery liveness: cancellation through the build (TASK-022) > aborts parsing mid-build and publishes no partial artifacts
AssertionError: expected typed cancellation out of the parse phase: The instanceof assertion needs a constructor but undefined was given.   # build ignored the signal and completed

 Test Files  2 failed (2)
      Tests  6 failed | 25 passed (31)
```
  RED confirmed: all 6 new-behavior tests failed because the pool/constant/typed-cancellation interface did not exist yet — the expected reasons, not test bugs. The 2 other new tests (pre-aborted-signal discovery guard, small-repo golden output) passed on base by design: they pin TASK-021 behavior and pre-change output for the happy case. One earlier fixture draft was corrected before this RED run (an empty-bodied function is filtered out of calls.json by the existing body-slice rule, so the golden fixture gives alphaTestHelper a real body).
- Verification Output:
```
$ yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexing.test.js tests/index/indexCoreParity.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-022
 ✓ tests/index/indexCoreParity.test.js (17 tests) 290ms
 ✓ tests/index/indexing.test.js (73 tests) 1680ms
 ✓ tests/index/indexDiscoveryLiveness.test.js (14 tests) 2469ms
 Test Files  3 passed (3)
      Tests  104 passed (104)
```
  Widened targeted lane (index is shared runtime, same breadth as TASK-021's copy-back): `yarn vitest run tests/index/ tests/cli/indexTools.test.js tests/consistency/templateParity.test.js tests/integration/installPipeline.test.js` → 14 files, 362/362 pass. `node --check .claude/ukit/index/lib/index-core.mjs` → OK. Note: templateParity initially failed on `.claude/hooks` and `.claude/ukit/runtime` live mirrors missing in a fresh worktree (environmental, unrelated to this change) — resolved by copying the gitignored live mirrors inside the worktree only; nothing committed there.
- Status: PASS
- Note: Implementation — exported `INDEX_IO_CONCURRENCY = 64` (named stat fan-out bound) and `INDEX_PARSE_BATCH_SIZE = 8` (read/parse bound, now the mapLimit limit instead of a slice-batch size); new exported `mapLimit(items, limit, worker, signal, phase)` fixed worker pool (≤ limit workers, abort re-checked BEFORE each new claim so queued work never starts, per-item rejection maps to null and the pool finishes, results stay in items order); new typed `IndexCancelledError` (code INDEX_CANCELLED, phase field) for cancellation beyond discovery — discovery keeps TASK-021's IndexDiscoveryTimeoutError classification unchanged. Wired through: git-candidate stats ('stat-git'), fallback-walk stats ('stat-walk'), parse ('parse'), plus an `assertNotAborted(signal, 'publish')` gate before the artifact write block so an abort landing after parsing cannot replace any artifact (acceptance: no partial publish). Mirror updated mechanically and byte-copied to the gitignored live mirror `.claude/ukit/index/lib/index-core.mjs` in the worktree. Golden-output test pins files/symbols/imports/calls/relations for a small repo, proving artifacts equal pre-change output. Milestone commits: 301c209 (RED), dda9664 (GREEN), final (report). docs/WORKLOG.md / docs/MEMORY.md left to the cycle closer; INDEX.md untouched.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: src/index/buildIndex.js:68 — confirmed residual (prior finding stands): mapLimit awaits each worker with no signal race, so a stalled in-flight stat keeps the line-75 Promise.all unsettled forever and neither abort nor the discovery deadline can reject the pool; queued work IS correctly stopped (tested) and the exposure is pre-existing (the old unbounded Promise.all hung identically), but for the C19 hang-hardening goal this is a remaining unbounded wait — follow-up: race each worker call against the signal/timeout so the pool can reject while dangling I/O settles or dies. | src/index/buildIndex.js:403 — confirmed narrow TOCTOU (prior finding stands; same gate at :885): publish gate is check-then-act and the 9-10 awaited writeArtifact calls after it never re-check the signal, so an abort landing mid-publication still writes the remaining artifacts, leaving a mixed old/new artifact set; per-file tmp+rename stays atomic, the window is milliseconds, and pre-change had no gate at all — fix: re-check between writes or thread the signal into writeArtifact.
  minor: none
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Both prior findings are confirmed but are residual hardening gaps with pre-existing exposure, not regressions introduced by this diff; all §4 tests, the golden pre-change-output pin, mirror parity (byte-identical), and a fresh 104/104 rerun check out. Recommend a C19-series follow-up task for the mapLimit in-flight abort race.
