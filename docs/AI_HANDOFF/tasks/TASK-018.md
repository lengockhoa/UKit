# TASK-018 — Classify output overflow and cap hook-chain latency

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H06,H07

## Goal
Treat ENOBUFS as output overflow, not timeout, and prevent chain budgets from growing linearly to 24 seconds without a critical-path ceiling.

## Target Files
- `.claude/ukit/runtime/hook-chain-runner.mjs`, template mirror — failure taxonomy and capped total budget.
- `.omp/hooks/pre/ukit-bridge.js`, template mirror — consume taxonomy and redact diagnostics.
- `tests/hooks/ompHookBridge.test.js` — overflow/budget regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | child emits 3 MiB | `failureKind=output-overflow`, not `killed/timeout` |
| edge | six children near per-child limit | chain stops at configured global ceiling |
| edge | fail-closed security child overflows | block with redacted infrastructure message |
| happy | normal six-hook chain | order and decisions preserved |

## Test Files
- `tests/hooks/ompHookBridge.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/ompHookBridge.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Overflow, timeout, signal, and exit-code failures are distinct.
- [ ] Total PreToolUse chain ceiling is explicit and tested.
- [ ] No hook stdout content containing possible secrets enters telemetry.

## Dependencies
- TASK-016

## Interfaces
- Consumes: TASK-016 process result.
- Produces: runner result with `failureKind` and `budgetExhausted`.

## Discussion
Do not silently raise `MAX_BUFFER_BYTES`; classify and constrain output at the emitting hook where possible.
