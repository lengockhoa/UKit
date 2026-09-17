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

### 2026-09-17 · executor · claude-code (bao-sonnet) — fix round 1

Root cause of the critical: the env-gated deadline was a bare
`setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()` — it exited with **no stdout**,
and `completion-gate.sh` reads "exit 0 + empty capture" as a clean release. So a hung
completion evaluator *released* Stop instead of fail-closed blocking it.

Reproduced before fixing: a ledger stub that never exits and never writes, run with
`UKIT_HOOK_DEADLINE_MS=400` (below the coordinator's own `LEDGER_BUDGET_MS=1500`, so the
coordinator's deadline — not the child budget — ends the run). Pre-fix the coordinator exits 0
with empty stdout; pre-fix at the wrapper level the same shape produces no block at all.

Design decision (recorded per autonomy model): the canonical self-kill line is kept **verbatim**,
because `tests/consistency/hookWatchdogCoverage.test.js` enforces that exact literal as the
orphan-leak gate for every shipped node-spawning hook. The fail-closed block is therefore
emitted from a `process.on('exit')` handler (exit listeners run before termination, unlike a
write issued after `process.exit`), gated by a `deadlineReached` flag set by a timer 1ms ahead
of the self-kill — so only a run the deadline actually **cut short** blocks; a healthy run that
merely finished near the budget still releases silently. `emitDeadlineBlock`/`writeDecisionLine`
use `fs.writeSync(1, …)` and a single `decisionEmitted` flag, so process exit can never drop a
buffered pipe write and a Stop can never carry two decisions. The deadline path also SIGKILLs
any in-flight evaluator child (`liveEvaluatorChildren`) rather than orphaning it to launchd —
verified manually: 0 orphaned `execution-ledger.mjs` processes after the deadline path.

Parity note: the worktree ships no live `.claude/` mirror at all (head of Task-025 had no
`.claude/hooks`, `.claude/ukit`, `.claude/agents`, …). `tests/consistency/templateParity.test.js`
resolves its root from `process.cwd()`, and vitest's cwd is the MAIN repo, so in-worktree that
test validates the main repo's live tree and passes vacuously. To exercise the shipped template
copy honestly I materialized the live mirror in the worktree
(`.claude/hooks`, `.claude/ukit` from `templates/.claude/…`), confirmed `templateParity` green
against the actual worktree files, and edited the template copy (the shipped source). The live
mirror is gitignored and therefore not part of this diff.

## Progress (fix round 1)
- 2026-09-17T20:07:00+07:00 · milestone: stop-coordinator-deadline-fail-closed · last-green: 34/34 pass in tests/hooks/{stopCoordinator,completionGateWrapper,taskWatchdog}.test.js plus tests/consistency/{templateParity,hookWatchdogCoverage}.test.js 7/7 · files: templates/.claude/ukit/runtime/stop-coordinator.mjs, tests/hooks/stopCoordinator.test.js, tests/hooks/completionGateWrapper.test.js · drift: none

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  $ node_modules/.bin/vitest run tests/hooks/stopCoordinator.test.js tests/hooks/completionGateWrapper.test.js --root .worktrees/task-025
  (pre-fix coordinator restored from HEAD; new regression tests only)

  FAIL  tests/hooks/completionGateWrapper.test.js > ... > wrapper blocks fail-closed when the coordinator hits its hook deadline (end-to-end)
  AssertionError: expected '' not to be ''
   ❯ tests/hooks/completionGateWrapper.test.js:133:38
      131|     expect(result.status).toBe(0);
      132|     // Non-negotiable: a coordinator that blew its deadline must not r…
      133|     expect(result.stdout.trim()).not.toBe('');

  FAIL  tests/hooks/stopCoordinator.test.js > ... > regression: completion evaluator hangs past the hook deadline → fail-closed block, not a silent release
  AssertionError: expected null not to be null
   ❯ tests/hooks/stopCoordinator.test.js:449:26
      449|     expect(decision).not.toBeNull();

  FAIL  tests/hooks/stopCoordinator.test.js > ... > regression: deadline path emits exactly one decision and never double-mutates watchdog state
  AssertionError: expected [] to have a length of 1 but got +0
   ❯ tests/hooks/stopCoordinator.test.js:471:19
      471|     expect(lines).toHaveLength(1);

  FAIL  tests/hooks/stopCoordinator.test.js > ... > degradation guard: deadline block is a real fail-closed decision with a redacted reason
  TypeError: redactDeadlineReason is not a function (pre-fix module does not export it)

   Test Files  2 failed (2)
        Tests  4 failed | 20 passed (24)
Verification Output: |
  $ node_modules/.bin/vitest run tests/hooks/stopCoordinator.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/taskWatchdog.test.js --root .worktrees/task-025

   RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-025

   ✓ tests/hooks/completionGateWrapper.test.js (5 tests) 568ms
     ✓ ... > wrapper blocks fail-closed when the coordinator hits its hook deadline (end-to-end) 445ms
   ✓ tests/hooks/stopCoordinator.test.js (19 tests) 1310ms
     ✓ ... > regression: completion evaluator hangs past the hook deadline → fail-closed block, not a silent release 431ms
     ✓ ... > regression: deadline path emits exactly one decision and never double-mutates watchdog state 454ms
   ✓ tests/hooks/taskWatchdog.test.js (10 tests) 2601ms

    Test Files  3 passed (3)
         Tests  34 passed (34)

  Adjacent gates (fix round 1):
  - tests/consistency/hookWatchdogCoverage.test.js: 5 passed — the canonical self-kill arm literal is
    preserved, so the orphan-leak gate for wrapped runtime scripts stays green (this gate failed
    during development when the deadline was restructured without keeping the literal; fixed).
  - tests/consistency/templateParity.test.js: 2 passed — with the worktree live mirror materialized
    from templates (see parity note above).
  - tests/hooks/ + tests/consistency/ full run: 763 passed, 5 failed — the identical 5 failures
    reproduce at baseline HEAD (configDocsSync, ompContextLayer ×2, solutionDiscipline{Delivery,
    Implementer,ReviewerRubric} live-mirror ENOENT, ompHookBridge live ENOENT); no new failures.
  - tests/liveness/ tests/core/ tests/manifest/: 505 passed, 3 failed — all 3 reproduce at baseline
    (runtimeConfigCompactDefault ×2, hangScenarios index-deadline).
  - tests/integration/packageArtifact.test.js: 6 failures reproduce at baseline. Two causes, both
    pre-existing: (a) the packed artifact cannot resolve `yaml` because the worktree has no
    node_modules; (b) the unpacked-size ceiling is 6,230,000 and measured unpacked size at HEAD is
    already 6,277,714 (pre-fix), so the ceiling was broken before this change. This fix adds ~3.4 KB
    (measured unpacked with fix: 6,281,528), which does not alter the pass/fail outcome — the
    assertion fails at HEAD either way. Deliberately NOT raised: the reviewer for Task-025 flagged a
    single critical and asked for a regression test per critical; re-raising a byte ceiling is a
    separate, explicitly-documented convention in that test and is out of scope for a fix round.
Status: PASS
Note: The one `critical` finding is fixed and covered by 4 new regression tests (unit + sandbox
end-to-end + real-wrapper end-to-end), all of which fail on pre-fix code. No `important` or `minor`
findings existed. Deadline path now blocks fail-closed, redacted, exactly once, and reaps its
evaluator child. Pre-existing worktree failures (missing gitignored live mirrors, absent
node_modules for the packed-artifact suite, and the already-exceeded unpacked ceiling) are
unrelated to this diff and reproduce at baseline HEAD.


## Reviewer Verdict (round 2)

VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: none
ROUND1_RESOLUTION: |
  critical (deadline silent release) — RESOLVED in b814101. The env-gated deadline no
  longer exits silently: a `deadlineReached` flag armed 1ms ahead of the verbatim
  canonical self-kill gates a synchronous `process.on('exit')` handler that emits the
  fixed redacted fail-closed block via `fsSync.writeSync(1, …)` (un-droppable by
  process.exit) and SIGKILLs `liveEvaluatorChildren` instead of orphaning them to
  launchd. A shared `decisionEmitted` gate now funnels ALL emissions (deadline, main,
  catch path) through `writeDecisionLine`, so one Stop can never carry two JSON
  decisions — including the race where the deadline fires after main() already wrote.
  The reviewer's requested end-to-end deadline test was added
  (completionGateWrapper.test.js: real wrapper + real coordinator, deadline below the
  ledger budget) plus two sandbox regressions and a unit degradation guard; all four
  were demonstrated RED on the pre-fix module. A slow-but-healthy run that lingers past
  the deadline still resolves fail-closed — the intended direction given the harness is
  tearing the hook down at that point anyway; not a defect.
  Verified on main: task §Verification Commands → 34/34 PASS;
  tests/consistency/{hookWatchdogCoverage,templateParity} → 7/7 PASS;
  templates ↔ live `.claude/` mirror byte-identical.
NEXT_STATUS_FOR_INDEX: approved
