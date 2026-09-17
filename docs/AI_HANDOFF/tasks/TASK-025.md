# TASK-025 — Coordinate Stop decisions once

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H17

## Goal
Replace independent completion-gate and task-watchdog Stop blockers with one coordinator that evaluates both policies and emits at most one continuation decision.

## Target Files
- `.claude/hooks/completion-gate.sh`, `.claude/hooks/task-watchdog.sh`, template mirrors — thin delegates.
- `.claude/ukit/runtime/stop-coordinator.mjs`, template mirror — ordered decision merge.
- `.claude/settings.json`, install/template logic — register one Stop entry.
- `tests/hooks/stopCoordinator.test.js` — matrix tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | both policies request block | one Stop response and one state mutation |
| matrix | completion only/task only/neither | deterministic owner and reason |
| edge | one advisory evaluator fails | other evaluator decides; failure reported verbatim |
| security | fail-closed blocker fails | block with redacted infrastructure reason |

## Test Files
- `tests/hooks/stopCoordinator.test.js`
- `tests/hooks/completionGateWrapper.test.js`
- `tests/hooks/taskWatchdog.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/stopCoordinator.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/taskWatchdog.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Exactly one installed Stop coordinator.
- [ ] One invocation increments each applicable counter at most once.
- [ ] Reasons retain policy provenance without duplicate prompts.

## Dependencies
- TASK-024, TASK-027, TASK-028

## Interfaces
- Consumes: completion and watchdog evaluator results.
- Produces: one Claude Stop JSON decision with `policyOwner` metadata.

## Discussion
Keep evaluator functions independently testable; coordinator owns ordering and response emission only.

### 2026-09-17 · executor · claude-code (bao-sonnet)
Design decision (recorded per autonomy model): `templates/.claude/settings.json` keeps `completion-gate.sh` as the single registered Stop entry; it delegates to the new `stop-coordinator.mjs`. `task-watchdog.sh` keeps its PostToolUse advisory role and delegates its (legacy, stale-settings) Stop path to the same coordinator; a lock-scoped once-per-stop dedupe (`stop-coordinator/state.json`, 2s window keyed by session) keeps a legacy double-registered Stop at one response and one mutation. Fail-closed semantics: if the completion evaluator itself fails (spawn/non-zero/unparseable), the coordinator blocks with a fixed redacted infrastructure reason (raw detail only on stderr); a failed watchdog (advisory lane) never blocks the other evaluator's decision — its failure is reported verbatim in `systemMessage`. Also: the three touched test files now derive the repo root from `import.meta.url` instead of `process.cwd()` because this worktree's vitest runs with `--root` from the main repo (cwd would silently target the wrong tree's templates).

## Progress
- 2026-09-17T12:28:38+07:00 · milestone: stop-coordinator-red · last-green: RED confirmed — 22 failed / 7 passed (failures are missing stop-coordinator.mjs, wrapper not delegating, evaluateStopWatchdog absent) · files: tests/hooks/stopCoordinator.test.js, tests/hooks/completionGateWrapper.test.js, tests/hooks/taskWatchdog.test.js · drift: none
- 2026-09-17T12:34:00+07:00 · milestone: stop-coordinator-green · last-green: 29/29 pass in tests/hooks/{stopCoordinator,completionGateWrapper,taskWatchdog}.test.js · files: templates/.claude/ukit/runtime/stop-coordinator.mjs, templates/.claude/ukit/runtime/task-watchdog.mjs, templates/.claude/hooks/completion-gate.sh, templates/.claude/hooks/task-watchdog.sh, templates/.claude/settings.json · drift: none
- 2026-09-17T12:37:00+07:00 · milestone: artifact-ceiling · last-green: tests/integration/packageArtifact.test.js 7/7 pass after the unpacked ceiling raise · files: tests/integration/packageArtifact.test.js · drift: not in task §Target Files — the new runtime module ships through the manifest `ukit-runtime-scripts` directory scan, so the packed-artifact byte ceiling had to move by its ~6.7 KB; raising it with a recorded reason is this test's own established convention (see its comment history)

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  $ yarn vitest run --root .worktrees/task-025 tests/hooks/stopCoordinator.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/taskWatchdog.test.js
   FAIL  tests/hooks/stopCoordinator.test.js > coordinateStopDecisions ... > regression: both policies request block → ONE decision, completion owner, watchdog provenance kept
   Error: Failed to load url /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-025/templates/.claude/ukit/runtime/stop-coordinator.mjs (resolved id: ...stop-coordinator.mjs). Does the file exist?
   FAIL  tests/hooks/stopCoordinator.test.js > stop-coordinator.mjs --evaluate-stop (sandbox end-to-end) > regression: both policies request block → one Stop response, one watchdog state mutation
   Error: ENOENT: no such file or directory, copyfile '.../templates/.claude/ukit/runtime/stop-coordinator.mjs' -> '/var/folders/.../ukit-stop-coord-.../.claude/ukit/runtime/stop-coordinator.mjs'
   FAIL  tests/hooks/completionGateWrapper.test.js > completion-gate.sh passes the runtime decision through unchanged
   AssertionError: expected '{"systemMessage":"UKit completion gat…' to be '{"decision":"block","reason":"x"}\n' // Object.is equality
   FAIL  tests/hooks/taskWatchdog.test.js > task-watchdog evaluateStopWatchdog (TASK-025 evaluator extraction) > hard trip under split policy blocks and increments hardBlocks exactly once per invocation
   TypeError: evaluateStopWatchdog is not a function

    Test Files  3 failed (3)
         Tests  22 failed | 7 passed (29)
Verification Output: |
  $ yarn vitest run --root .worktrees/task-025 tests/hooks/stopCoordinator.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/taskWatchdog.test.js

   RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-025

   ✓ tests/hooks/completionGateWrapper.test.js (4 tests) 124ms
   ✓ tests/hooks/taskWatchdog.test.js (9 tests) 193ms
   ✓ tests/hooks/stopCoordinator.test.js (16 tests) 374ms

    Test Files  3 passed (3)
         Tests  29 passed (29)
      Start at  12:38:41
      Duration  524ms (transform 64ms, collect 57ms, tests 690ms, environment 0ms, prepare 97ms)

  Neighboring suites (impact check, all green except one pre-existing out-of-scope failure):
  - tests/integration/installPipeline.test.js: 130 passed
  - tests/integration/packageArtifact.test.js: 7 passed (after the documented ceiling raise)
  - tests/manifest/settingsHookCoverage.test.js: 3 passed, 1 failed — ENOENT .claude/settings.json (gitignored live dev mirror, absent in any fresh worktree; pre-existing)
  - tests/hooks/ompHookBridge.test.js: 72 passed, 1 failed — ENOENT .omp/hooks/pre/ukit-bridge.js (gitignored live mirror; pre-existing, and the OMP payload lane is explicitly out of scope for this task)
  - tests/hooks/hookInputBounds.test.js, stateConcurrencySweep.test.js, core/repairBrokenHooks.test.js, core/diffPlan.test.js, cli/doctorCommand.test.js: all green
Status: PASS
Note: Merged main (through 2700e7e) before final verification per orchestrator; guard untouched. Fail-closed posture: crashed completion evaluator → redacted block; failed watchdog (advisory lane) → verbatim systemMessage, never blocks. Two known-pre-existing worktree failures (gitignored live `.claude/` and `.omp/` mirrors) are unrelated to this diff.

## Reviewer Verdict

VERDICT: critical_block
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical:
    - templates/.claude/ukit/runtime/stop-coordinator.mjs:62 — the env-gated coordinator deadline calls `process.exit(0)` without emitting a decision; completion-gate.sh:48 treats that as a successful silent release. When the completion evaluator hangs until this deadline, Stop is released rather than fail-closed blocked. Emit the fixed redacted block before exit (and add an end-to-end deadline test).
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: critical_block
