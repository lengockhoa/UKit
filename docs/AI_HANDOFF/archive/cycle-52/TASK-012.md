# TASK-012 — M06.2 bounded dynamic workflow + program orchestration experiment

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M06 isolation)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-022, FR-023; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement the bounded dynamic-workflow experiment: compose only from a frozen known-block catalog, validate the graph before execution, run a dependency-graph program with per-task route/completion, and enforce finite breakers (max attempts, distinct strategies, global no-progress, genuine blocker). Disabled-by-default; no auto-promotion; no new state DB.

## Target Files

- `src/core/experiments/dynamicWorkflow.js` (new) — `composeWorkflow`, `validateComposition`, `runProgram`, `KNOWN_BLOCKS` catalog; breakers `maxAttemptsPerFailure` + `noProgressCap`; reuses the C10 record shape for program state (no new store).

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | compose from known blocks → validate → run sandbox program | valid graph executes; per-task completion predicates honored | block catalog fixture |
| 2 | unit (happy) | dependency graph of bounded tasks | tasks run in dependency order, each with own route/completion | program fixture |
| 3 | edge (invalid-graph) | cycle / unknown block / budget-permission-ownership violation | `validateComposition` rejects with named reason | bad-graph fixtures |
| 4 | edge (liveness) | no-progress loop / repeated identical failure | finite breaker → genuine blocker, never infinite; identical retry ≠ progress | fault-injection fixture |
| 5 | edge (disabled) | `experiments.dynamicWorkflow.enabled=false` | zero calls, zero prompt content | disabled config |
| 6 | edge (fallback) | composed step fails mid-run | degrade to best stable workflow; no auto-promotion of the composition | failure fixture |

## Test Files

- `tests/core/experimentsDynamicWorkflow.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/experimentsDynamicWorkflow.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Only known blocks composable; graph validated before execution; finite breakers proven.
- [ ] Disabled → zero cost; no new state DB; no auto-promotion.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `experiments.dynamicWorkflow` config)

## Interfaces

- Consumes: `config.experiments.dynamicWorkflow` (TASK-001); the C10 record *shape* for program state is derived from the CONTRACTS.md C10 contract text (SPEC §7), NOT imported from TASK-006's `resumable-run.mjs` — TASK-006 and TASK-012 are same-wave, so no cross-task import.
- Produces: `composeWorkflow({blocks,constraints})→graph`, `validateComposition(graph)→{valid,errors}`, `runProgram({tasks})→result`, `KNOWN_BLOCKS`, breaker config `{maxAttemptsPerFailure,noProgressCap}`.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:W2T012 (feature-implementer)
- STATUS: PASS

### RED_OUTPUT

```
$ yarn test tests/core/experimentsDynamicWorkflow.test.js

 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-012

 ❯ tests/core/experimentsDynamicWorkflow.test.js (0 test)

⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/core/experimentsDynamicWorkflow.test.js [ tests/core/experimentsDynamicWorkflow.test.js ]
Error: Failed to load url ../../src/core/experiments/dynamicWorkflow.js (resolved id: ../../src/core/experiments/dynamicWorkflow.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-012/tests/core/experimentsDynamicWorkflow.test.js. Does the file exist?
 ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17

 Test Files  1 failed (1)
      Tests  no tests
error Command failed with exit code 1.
```

### Verification Output

```
$ yarn test tests/core/experimentsDynamicWorkflow.test.js

 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-012

 ✓ tests/core/experimentsDynamicWorkflow.test.js (6 tests) 5ms

 Test Files  1 passed (1)
      Tests  6 passed (6)
   Duration  155ms

Done in 0.54s.
```

### Files Changed

- `src/core/experiments/dynamicWorkflow.js` (new) — frozen `KNOWN_BLOCKS` catalog (scan-context/plan/edit/apply-patch/verify/report with permissions/owns/cost); `composeWorkflow` (catalog-only, disabled→`{status:'disabled'}`); `validateComposition` (rejects malformed-graph, duplicate-block, unknown-block, missing-dependency, cycle, permission-denied, ownership-conflict, budget-exceeded); `runProgram` (Kahn dependency order, per-task route/completion/strategies, runner as fault-injection hook, breakers `maxAttemptsPerFailure` + `noProgressCap` + strategies-exhausted, genuine-blocker classification, C10-shaped in-memory program state, fallback degradation, `promoted:false` always).
- `tests/core/experimentsDynamicWorkflow.test.js` (new) — 6 tests covering all §Test Cases.

### Note

- node_modules symlinked from repo root per constraint (not committed; gitignored).
- No cross-task import: C10 shape derived from CONTRACTS.md §C10 text only.
- Module unwired (fixtures only) per M06 isolation; zero cost when disabled.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/core/experimentsDynamicWorkflow.test.js
  result: 6 pass / 0 fail (fresh run on main, vitest 2.1.9)
TEST_PLAN_COVERAGE: all-followed — 6/6 cases incl. ≥2 edge cases (invalid-graph, liveness, disabled, fallback); RED_OUTPUT is a real suite failure (module-not-found, exit 1)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/experiments/dynamicWorkflow.js:390 — `noProgress` is cumulative program-wide, never reset on success or per task; doc comment says "consecutive non-completing attempts". Stricter/safer than documented (blocks earlier); either reset on completion or fix the comment.
    - file: src/core/experiments/dynamicWorkflow.js:439 — `programBlocked` skips ALL remaining tasks, not just dependents of the blocked task as the doc comment states. Fail-safe direction; align comment or skip only dependents.
    - file: src/core/experiments/dynamicWorkflow.js:484 — `blockers.push({taskId:null, reason:'fallback-failed'})` mutates the array after `result` was built; works because result.blockers is the same reference, but the fallback-failed blocker is not recorded in state.unresolvedFailures/escalationHistory. Cosmetic.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor model == reviewer model (devin/swe-2) — same-model refusal waived per human-approved Model-Tier Guard Override (PLAN.md §94, approved 2026-09-23 for C52). Module is unwired (M06 isolation); config contract matches runtimeConfig.js defaults/validators; C10 shape matches FR-012 contract text with bounded arrays; FR-023 scorecard correctly owned by TASK-011. No lint/typecheck script exists in package.json — verification-command rule satisfied.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
Reason: single-model harness — the only available model is devin/swe-2; executor and reviewer are necessarily the same model. Approved 2026-09-23 for C52 (PLAN.md §94).
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
