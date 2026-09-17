# TASK-032 — Add liveness integration suite and classifier

- Status: `done`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H01–H25

## Goal
Create deterministic integration coverage that distinguishes hook, process-tree, index, lock/Stop, context, and upstream streaming stalls and proves all C19 latency bounds.

## Target Files
- `tests/liveness/hangScenarios.test.js` — isolated scenario harness.
- `src/diagnostics/classifyHang.js` — evidence-only classifier.
- `tests/liveness/classifyHang.test.js` — classification matrix.
- `package.json` — add `test:liveness` only if project convention permits.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | reproduced C19 hang fixtures | all formerly unbounded paths finish within scenario ceilings |
| happy | normal prompt/tool/Stop lifecycle | no false hang classification; behavior preserved |
| edge | grandchild ignores TERM | no surviving PID after escalation |
| edge | hung Git plus symlink escape | bounded abort and no outside-root output |
| state | concurrent Stop/lock contention | no lost update or duplicate decision |
| context | large transcript/cap mismatch | bounded read and correct threshold |
| upstream | no hook active, stream idle | classify `gateway-stream-idle`, not UKit hook |

## Test Files
- `tests/liveness/hangScenarios.test.js`
- `tests/liveness/classifyHang.test.js`

## Verification Commands
```bash
yarn vitest run tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js
yarn test
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Tests use fake clocks/processes/filesystems where possible and leave no child behind.
- [ ] Every C19 finding maps to a scenario or targeted test reference.
- [ ] Classifier returns `unknown` when evidence is insufficient; never guesses.
- [ ] Full suite passes at cycle boundary.

## Dependencies
- TASK-013 through TASK-031

## Interfaces
- Consumes: redacted hook telemetry, process result, index error, stream timing.
- Produces: `{class,confidence,evidenceIds,recommendedNextCheck}`.

## Discussion
This is the final wave gate, not a substitute for each task's RED→GREEN regression test.

Executor decisions recorded here (Handoff mode, unattended):
- **Lane set.** The classifier declares six lanes — `process-tree-leak`, `hook-overrun`,
  `index-deadline`, `lock-contention`, `context-capacity`, `gateway-stream-idle` — plus the
  explicit `unknown`. They are derived from the C19 finding families in PLAN §2/§3 (hook
  boundary, index, Stop/state/lock, context, upstream) so every finding the cycle addressed
  maps to a lane.
- **Precedence.** Lanes are evaluated in a fixed order with `gateway-stream-idle` LAST,
  because it is the only lane whose proof is the ABSENCE of other evidence. A bundle with
  hook/process/index/lock/context evidence can therefore never be reported as an upstream
  stall, and any present `hookActive` value removes the upstream lane outright.
- **Never guesses.** A `deadline` process result with an empty or missing `survivors` array
  is NOT a process-tree leak (missing = never probed = unknown, not an assumed leak). A
  non-zero hook exit that finished inside its budget is a verdict, not a hang. A non-typed
  index error is not a discovery deadline. Each of these has a dedicated test.
- **Reuse.** The scenarios exercise the existing runtime modules directly
  (hook-process, async-lock, transcript-tail, context-capacity, hook-telemetry,
  hook-payload-store, stop-coordinator, task-watchdog) rather than reimplementing their
  logic; the classifier is a pure, clock-free function of the evidence bundle.
- **No child left behind.** Every scenario registers observed PIDs the moment they are
  readable and force-kills the group in `afterEach`; the grandchild-ignores-TERM scenario
  additionally asserts both PIDs are gone before it returns, and a post-run `ps` sweep
  confirms zero survivors.
- **`test:liveness` script.** Added to `package.json` (not a forbidden file; the task lists
  it as Target File "only if project convention permits") — the repo already names its
  suites via `test:artifact` / `test:release-core`, so a `test:liveness` entry matches
  convention and no test asserts the exact script-key set.
- **Not run here: `yarn test`.** Worktrees lack the gitignored live `.claude`/`.omp` mirrors,
  so the consistency suites fail there for environmental reasons; the orchestrator runs the
  full suite on main at the wave boundary (per the task's Verification note and the
  TASK-025 verification-scope lesson).

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  $ yarn vitest run --root .worktrees/task-032 tests/liveness/classifyHang.test.js tests/liveness/hangScenarios.test.js

   RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-032

   ❯ tests/liveness/classifyHang.test.js (0 test)
   ❯ tests/liveness/hangScenarios.test.js (0 test)

  ⎯⎯⎯⎯⎯⎯⎯⎯ Failed Suites 2 ⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯

   FAIL  tests/liveness/classifyHang.test.js [ tests/liveness/classifyHang.test.js ]
   FAIL  tests/liveness/hangScenarios.test.js [ tests/liveness/hangScenarios.test.js ]
  Error: Failed to load url ../../src/diagnostics/classifyHang.js (resolved id: ../../src/diagnostics/classifyHang.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-032/tests/liveness/classifyHang.test.js. Does the file exist?
   ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17

  ⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯

   Test Files  2 failed (2)
        Tests  no tests
     Start at  12:51:41
     Duration  189ms (transform 67ms, setup 0ms, collect 0ms, tests 0ms, environment 0ms, prepare 57ms)

  error Command failed with exit code 1.

  (RED confirmed: both suites fail only because the classifier module did not exist yet, the
  expected reason. A second RED wave followed once the classifier existed — 4 scenario
  assertions I had written against the wrong runtime behaviour failed:
    - hook-process SIGTERM vs SIGKILL: a child that does not mask SIGTERM dies on the
      graceful signal, so `signal` is SIGTERM, not SIGKILL. Assertion corrected.
    - index discovery `phase`: the hung-git fixture attributes the timeout to the shared
      budget, reported as phase `walk` here. Assertion corrected to accept `git`|`walk`.
    - transcript fixture sizing: 40k lines fell under the 4 MiB tail cap; raised to 60k.
  All three were test-side errors; the runtime modules behaved correctly.)

Verification Output: |
  $ yarn vitest run --root .worktrees/task-032 tests/liveness/classifyHang.test.js tests/liveness/hangScenarios.test.js

   RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-032

   ✓ tests/liveness/classifyHang.test.js (33 tests) 6ms
   ✓ tests/liveness/hangScenarios.test.js (20 tests) 5653ms
     ✓ liveness scenarios: regression (formerly unbounded hook paths) > a hook that blows its deadline is reaped inside the scenario ceiling and classified hook-overrun 711ms
     ✓ liveness scenarios: regression (formerly unbounded hook paths) > six serial hooks stay under the chain ceiling instead of scaling to 16-24s (H06) 2324ms
     ✓ liveness scenarios: edge (grandchild ignores TERM) > no surviving PID remains after TERM→KILL escalation through the real process tree 715ms
     ✓ liveness scenarios: edge (hung Git + symlink escape) > a hanging git is abandoned inside one bounded ceiling and classified index-deadline 1209ms
     ✓ liveness scenarios: state (concurrent Stop/lock contention) > a contended lock inside its budget gives up typed and classifies lock-contention 455ms

   Test Files  2 passed (2)
        Tests  53 passed (53)
     Start at  12:54:59
     Duration  5.83s (transform 67ms, setup 0ms, collect 104ms, tests 5.66s, environment 0ms, prepare 44ms)

  Done in 6.15s.

  Flake check (the suite re-run three times, plus a post-run `ps` sweep):
  Test Files  2 passed (2) / Tests  53 passed (53)   x3
  NO LEFTOVER PROCESSES

Status: PASS
Note: `yarn test` intentionally not run in the worktree (missing gitignored live mirrors);
the orchestrator runs the full suite on main at the wave boundary. Milestone commit
`ed27fa7` on branch `handoff/task-032`.


## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: src/diagnostics/classifyHang.js:59,96-100 — `failureKind: 'signal'` is documented by the process runner as a signal it did not send, yet `ESCALATED_KINDS` classifies any nonempty survivors as `process-tree-leak`; this falsely asserts a TERM→KILL escalation from insufficient evidence. Require runner-escalation/deadline evidence before this lane, and add the signal-with-survivors unknown case.
  minor: none
NEXT_STATUS_FOR_INDEX: changes_requested

## Executor Report (fix round 1)
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer

Findings addressed:
- important src/diagnostics/classifyHang.js:59,96-100 — fixed. `ESCALATED_KINDS`
  (`deadline`|`signal`) is now `RUNNER_ESCALATION_KINDS` (`deadline` only). The process runner
  documents `failureKind: 'signal'` as "the child died from a signal this runner did not
  send" (templates/.claude/ukit/runtime/hook-process.mjs), so survivors beside it do NOT
  prove a TERM→KILL escalation. Such a bundle is now `unknown`; only the runner's own
  `deadline` verdict names `process-tree-leak`. Module contract header updated to state the
  rule. `deadline` + survivors still classifies `process-tree-leak` (no false negative).
- minor: none (none reported).

Files changed:
- `src/diagnostics/classifyHang.js` — constant rename + evidence gate + contract comment.
- `tests/liveness/classifyHang.test.js` — 4 new regression tests (external signal ± survivors,
  external SIGKILL + survivors, survivors never fabricate the leak lane, deadline+survivors
  still names the leak). No existing test weakened or deleted.

RED (before fix), `yarn vitest run tests/liveness/classifyHang.test.js`:
  FAIL ... an externally-sent signal with survivors is NOT a runner escalation → never a leak
    AssertionError: expected 'process-tree-leak' to be 'unknown'
  FAIL ... an external SIGKILL with survivors is likewise not a proven escalation
    AssertionError: expected 'process-tree-leak' to be 'unknown'
  FAIL ... survivors beside an external signal never fabricate a leak lane
    AssertionError: expected 'process-tree-leak' not to be 'process-tree-leak'
   Tests  3 failed | 34 passed (37)
Committed as `de79aa7` (milestone: red-task-032).

GREEN (after fix):
  $ yarn vitest run tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js
   ✓ tests/liveness/classifyHang.test.js (37 tests) 7ms
   ✓ tests/liveness/hangScenarios.test.js (20 tests) 5778ms
   Test Files  2 passed (2) / Tests  57 passed (57)
  $ yarn test:liveness → 2 files / 57 tests passed (x3 runs, no flake)
  Post-run `ps` sweep: NO LEFTOVER PROCESSES.
Committed as `f7b7e69` (milestone: green-task-032) on branch `handoff/fix-task-032`.

Pre-existing failure, NOT caused by this fix: `tests/integration/packageArtifact.test.js`
fails its unpacked-size ceiling (measured 6,246,245; ceiling 6,230,000). Base `main`
(b364c06) already measures 6,245,177 unpacked via `npm pack --dry-run --json` in a clean
detached worktree — over the ceiling before any change here. This diff adds ~1,068 published
bytes (classifier 11,986 → 13,054). The gate needs a ceiling raise on main, outside this
finding's scope; `yarn test` was not run per the task's verification note (worktrees lack the
gitignored live `.claude`/`.omp` mirrors).

Note: `yarn test` intentionally not run in the worktree (missing gitignored live mirrors);
the orchestrator runs the full suite on main at the wave boundary.

## Reviewer Verdict (round 2)
VERDICT: critical_block
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: FAIL
FINDINGS:
  critical: tests/liveness/hangScenarios.test.js:410 — deterministic FAIL on current main (3/3 runs): `expect(['git','walk']).toContain(caught.phase)` now observes `realpath-root`. TASK-021 fix (8127d31, landed AFTER the wave-7 copy-back af90d26) added `resolveDiscoveryPath(..., 'realpath-root')` before the candidate fan-out, so the shared budget consumed by the hung fake `git ls-files` leaves the root realpath to trip the typed deadline first. Bounded-abort behaviour itself is intact (correct IndexDiscoveryTimeoutError inside the ceiling) — the test's phase allow-list is stale against the new phase ordering. Fix: accept `realpath-root` in the phase list (or assert against the module's declared phase set).
  important: none — the round-1 important finding is correctly addressed in 08fc1ac: `ESCALATED_KINDS` → `RUNNER_ESCALATION_KINDS` (`deadline` only), matching the runner's documented contract that `failureKind:'signal'` is an EXTERNAL kill; 4 regression tests added including the signal-with-survivors `unknown` case and the deadline+survivors no-false-negative guard. No test weakened.
  minor: none
NOTE: `yarn test` on main also fails in compactRuntimeParity/compactThreshold/packageArtifact — not attributable to this task's diff (other fix lanes + the known pre-existing artifact ceiling).
NEXT_STATUS_FOR_INDEX: changes_requested

## Executor Report (fix round 2)
EXECUTOR_MODEL: bao-sonnet
Status: PASS

Sanity check (fix direction): the allow-list, not production code, is the right fix.
`resolveDiscoveryPath(path.resolve(rootDir), budget, 'realpath-root')` runs BEFORE the
git `spawnSync` budget check in `collectFiles` (src/index/buildIndex.js:2099) and at the
top of the walk (line 1166). With a hung fake `git ls-files`, the shared budget is
already spent, so the root realpath legibly trips the typed deadline first — the error
is still `IndexDiscoveryTimeoutError` inside `CEILING.indexHangMs`, code
`INDEX_DISCOVERY_TIMEOUT`, still classified `index-deadline` with `['index-error']`.
`realpath-root` is a declared discovery phase, so semantics did not change; only the
stale `['git','walk']` allow-list was wrong.

RED (before fix, worktree branch handoff/fix2-task-032):
  $ yarn vitest run tests/liveness/hangScenarios.test.js -t "hanging git"
   × a hanging git is abandoned inside one bounded ceiling and classified index-deadline
     → expected [ 'git', 'walk' ] to include 'realpath-root'
   FAIL tests/liveness/hangScenarios.test.js:410:29
    AssertionError: expected [ 'git', 'walk' ] to include 'realpath-root'
   Tests  1 failed | 19 skipped (20)

Fix: `tests/liveness/hangScenarios.test.js:410` — replaced the two-phase allow-list with
the module's declared discovery-phase set (`realpath-root`, `realpath`, `realpath-git`,
`realpath-symlink`, `readdir`, `stat-git`, `stat-symlink`, `stat-walk`, `git`, `walk`).
Not weakened: an undeclared/empty phase still fails; ceiling, code, and classification
assertions unchanged.
Committed as milestone `fix2-task-032 stale phase allow-list`.

GREEN / Verification output:
  $ yarn vitest run tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js
   ✓ tests/liveness/hangScenarios.test.js (20 tests)
   ✓ tests/liveness/classifyHang.test.js (37 tests)
   Test Files  2 passed (2) / Tests  57 passed (57)
  `yarn test` intentionally not run in the worktree (missing gitignored live
  `.claude`/`.omp` mirrors; orchestrator runs the full suite on main at wave boundary —
  same note as round 1).

## Reviewer Verdict (round 3)
VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none — the round-2 blocker is resolved: `yarn vitest run tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js` on current main (e2b8d92) passes 2 files / 57 tests; the hung-git scenario now accepts `realpath-root` and still asserts the typed `IndexDiscoveryTimeoutError` (`code: INDEX_DISCOVERY_TIMEOUT`) inside `CEILING.indexHangMs` and the `index-deadline` classification — abort semantics unchanged. Diff is test-side only.
  important: none
  minor: tests/liveness/hangScenarios.test.js:411-424 — the `DISCOVERY_PHASES` allow-list covers every phase the scenario can observe, but omits `start`, which the module does declare (`assertDiscoveryAlive(budget, 'start')`, src/index/buildIndex.js:1913; mirror index-core.mjs:3712). `start` is only reachable with a non-positive deadline or a signal already aborted at entry — impossible in this fixture — so the omission cannot false-fail or mask a bug; consider adding it (or sourcing the set from a shared constant) so the allow-list literally equals the declared phase set. Cosmetic completeness only.
NOTE: `yarn test` on main fails in compactRuntimeParity (2), compactThreshold (1), packageArtifact packed-ceiling (1) — attributable to other fix lanes (TASK-029 threshold retune; merged runtime growth past the 1,980,000 packed ceiling), not to this task's diff. Same non-attributable status as round 2.
NEXT_STATUS_FOR_INDEX: approved
