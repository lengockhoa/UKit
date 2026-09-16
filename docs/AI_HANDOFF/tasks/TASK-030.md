# TASK-030 — Budget and cache skill-router hot paths

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H23

## Goal
Keep the 3,016-line router from repeatedly scanning/parsing unchanged inputs on prompt and tool hot paths. Split pure routing from bounded I/O and cache by content fingerprint.

## Target Files
- `.claude/ukit/index/route-task.mjs` and router modules — extract pure evaluator and cache adapter.
- `.claude/hooks/skill-router*.sh`, template mirrors — pass deadline/signal.
- `tests/index/skillRouterLiveness.test.js` — cache/budget regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | identical route input twice | second call avoids unchanged file reads |
| happy | uncached normal route | output equals current router contract and is cached |
| edge | config/skill metadata changes | fingerprint miss and correct recomputation |
| edge | cache malformed/unwritable | bounded recomputation; no hook failure |
| deadline | slow read fixture | returns safe reduced route before host deadline |

## Test Files
- `tests/index/skillRouterLiveness.test.js`
- `tests/index/taskRouting.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Router has an explicit top-level deadline and I/O budget.
- [ ] Cache key includes every input that affects routing.
- [ ] Cache never stores prompt bodies or secrets.

## Dependencies
- TASK-014, TASK-015

## Interfaces
- Consumes: `routeTask(input,{signal,deadlineMs,cache})`.
- Produces: route result with `cacheHit` and bounded diagnostic metadata.

## Discussion
Maintain output compatibility first; decomposition must not alter contracts/tier selection unintentionally.
