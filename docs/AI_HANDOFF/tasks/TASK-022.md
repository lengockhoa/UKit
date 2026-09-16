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
