# TASK-005 — dynamicWorkflow: catch runner/fallback throws in runProgram

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`runProgram` must honor its degrade contract: a throwing `runner` becomes a failure result, a throwing `fallback` yields status `blocked` — neither escapes as an exception.

## Target Files

- `src/core/experiments/dynamicWorkflow.js` — wrap `runner(...)` (:394) → `{status:'runner-threw', failure:String(err?.message ?? err)}`; wrap `fallback(...)` (:487) → push `{taskId:null, reason:'fallback-threw'}` blocker, return `status:'blocked'`.

## Progress

- 2026-09-25T18:46:00+07:00 · milestone: runner/fallback throw catch (FR-008) · last-green: tests/core/experimentsDynamicWorkflow.test.js 10/10 pass · files: src/core/experiments/dynamicWorkflow.js, tests/core/experimentsDynamicWorkflow.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | runner returns result, program completes | normal completion path unchanged | standard runProgram fixture |
| 2 | edge (throwing runner) | runner throws Error('boom') | treated as failure result; failure='boom' recorded; run continues to fallback path per contract | runner=()=>{throw new Error('boom')} |
| 3 | edge (throwing fallback) | fallback throws | status 'blocked', blockers[] has {taskId:null, reason:'fallback-threw'} | fallback=()=>{throw…} |
| 4 | regression | runner throw doesn't escape runProgram | runProgram resolves (no rejected promise) | fixture from #2 |

## Test Files

- `tests/core/experimentsDynamicWorkflow.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/experimentsDynamicWorkflow.test.js
```

## Acceptance Criteria

- [x] Mọi test ở §Test Cases PASS.
- [x] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [x] Docs/CHANGELOG cập nhật nếu user-facing. (N/A — internal experiment-gated degrade contract; see Executor Report)

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `runProgram({runner, fallback, …})` — resolves with `{status, blockers[]}`; adds `'runner-threw'` status and `'fallback-threw'` blocker reason (new enum values, internal).

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:task (Exec005)
- Status: PASS

### Change applied

- `src/core/experiments/dynamicWorkflow.js` — `runner(...)` call (now ~:419) wrapped in try/catch → throw becomes `{status:'runner-threw', failure:String(err?.message ?? err)}` and flows through the normal failure/breaker path; `fallback(...)` call (now ~:497) wrapped in try/catch → push `{taskId:null, reason:'fallback-threw'}` blocker and return `status:'blocked'`. (Task line numbers :394/:487 were pre-edit anchors; spec behavior applied at the actual call sites.)

### RED_OUTPUT (before fix — vitest run tests/core/experimentsDynamicWorkflow.test.js)

```text
FAIL  ... > treats a throwing runner as a failure result ...
Error: boom
 ❯ runner tests/core/experimentsDynamicWorkflow.test.js:286:15
 ❯ Module.runProgram src/core/experiments/dynamicWorkflow.js:415:22

FAIL  ... > treats a throwing fallback as blocked — pushes a fallback-threw blocker
Error: fallback exploded
 ❯ fallback tests/core/experimentsDynamicWorkflow.test.js:307:15
 ❯ Module.runProgram src/core/experiments/dynamicWorkflow.js:485:28

FAIL  ... > runner throw never escapes runProgram as an exception
AssertionError: expected [Function] to not throw an error but 'Error: boom' was thrown

Tests  3 failed | 7 passed (10)
```

### Verification Output (after fix — vitest run tests/core/experimentsDynamicWorkflow.test.js)

```text
RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-005

✓ tests/core/experimentsDynamicWorkflow.test.js (10 tests) 6ms

Test Files  1 passed (1)
     Tests  10 passed (10)
Duration  131ms
```

### Related-suite check

- `tests/audit/handoffContracts.test.js` — PASS (32 tests).
- `tests/core/runtimeConfig.test.js` — 1 failure in worktree (`orchestration.permissionMode` test owned by TASK-008): it reads `.ukit/storage/config.json`, which is gitignored and therefore absent in this fresh worktree; same suite passes 72/72 on main. Environmental, unrelated to this change.

### Note

- Verification ran via `../../node_modules/.bin/vitest` because the worktree has no `node_modules`; Node resolves the parent tree's copy. The task's `yarn vitest` command fails in this worktree for the same reason (`Command "vitest" not found`) — documented, not a code issue.
- No CHANGELOG update: internal degrade-contract fix inside an experiment-gated path; new enum values `'runner-threw'`/`'fallback-threw'` are internal per §Interfaces.
- Milestone commit `6b45d0f8` on `handoff/task-005` covers the two source/test files; this task-file update follows as a second commit.

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:task Exec005) — same-model EXPECTED under PLAN.md §Model-Tier Guard Override (human-approved, single-model host); separation preserved via independent subagent + fresh verification rerun
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/experimentsDynamicWorkflow.test.js
  result: 10 pass / 0 fail (fresh rerun on main, vitest 2.1.9)
TEST_PLAN_COVERAGE: all-followed — happy path, throwing runner (edge), throwing fallback (edge), non-escaping-throw regression case; RED_OUTPUT contains real failure traces
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: src/core/experiments/dynamicWorkflow.js:496 — fallback catch discards the thrown error; blocker keeps the spec-mandated 2-key shape {taskId:null, reason:'fallback-threw'} so no change required, but the throw detail is only recoverable via a debugger. Runner path records the message via failure signature — asymmetry noted, acceptable.
NEXT_STATUS_FOR_INDEX: approved
NOTES: runner try/catch correctly wraps only the invocation — typeof-runner TypeError (src:309) still throws early as designed; 'runner-threw' failure feeds failureSignature→'boom' so identical throws dedupe to 'repeated-identical-failure' before hitting noProgressCap; fallback-throw path returns the same {status:'blocked',...result,blockers} shape as the non-fallback tail. No shared-code touched beyond this file.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
