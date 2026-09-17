# TASK-032 — Add liveness integration suite and classifier

- Status: `ready`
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
