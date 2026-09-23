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
