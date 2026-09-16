# TASK-026 — Add vibecode liveness circuit breaker

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H18

## Goal
Preserve vibecode autonomy while preventing evidence-free Stop continuation from looping without an absolute liveness escape.

## Target Files
- `.claude/ukit/runtime/execution-ledger.mjs`, template mirror — progress-aware breaker.
- `tests/hooks/executionLedger.test.js` — continuation 0/6/20/100 regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | vibecode no progress through cap | final notice then loud release |
| progress | new write/test evidence before cap | breaker resets for current route only |
| edge | same evidence replayed | hash unchanged; does not reset breaker |
| compatibility | ordinary autonomy | existing `MAX_CONTINUATIONS=6` behavior unchanged |

## Test Files
- `tests/hooks/executionLedgerCli.test.js`
- `tests/hooks/completionGateWrapper.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/executionLedgerCli.test.js tests/hooks/completionGateWrapper.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Vibecode has a documented finite no-progress ceiling.
- [ ] Genuine new route-owned evidence resets the no-progress counter.
- [ ] Breaker releases loudly; it never fabricates completion.

## Dependencies
- TASK-027

## Interfaces
- Consumes: route evidence digest and continuation state.
- Produces: `{continue,capped,finalNotice,noProgressCount}`.

## Discussion
This is not the ordinary cap copied verbatim: vibecode may continue longer only while verifiable progress occurs.
