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
