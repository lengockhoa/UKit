# TASK-024 — Serialize task-watchdog state updates

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H16

## Goal
Prevent last-writer-wins loss when concurrent Stop invocations update watchdog hard-block counts. Atomic rename must be paired with serialized read-modify-write.

## Target Files
- `.claude/ukit/runtime/task-watchdog.mjs`, template mirror — locked state mutation.
- `tests/hooks/taskWatchdog.test.js` — concurrent increment regression.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | 16 concurrent increments | persisted count is 16, not 1 |
| edge | stale lock owner | safely reclaimed under existing ownership rules |
| edge | lock deadline expires | typed fail-open result; no unlocked mutation |
| happy | one update | existing JSON schema preserved |

## Test Files
- `tests/hooks/taskWatchdog.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/taskWatchdog.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Every state mutation uses one lock-scoped read-modify-write.
- [ ] No mutation runs unlocked after acquisition timeout.
- [ ] Temp files are cleaned after success/failure.

## Dependencies
- TASK-028

## Interfaces
- Consumes: `mutateWatchdogState(statePath, updater, {signal,deadlineMs})`.
- Produces: committed state or explicit `lock-timeout` outcome.

## Discussion
State loss is reproduced by 16 workers. Keep the test deterministic with a barrier before writes.
