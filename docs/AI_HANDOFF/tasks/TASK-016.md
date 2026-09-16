# TASK-016 — Kill timed-out hook process trees

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H03

## Goal
Guarantee timeout cleanup reaches descendants, not only the Bash wrapper. Use detached process groups on POSIX and a bounded TERM→KILL sequence.

## Target Files
- `.claude/ukit/runtime/hook-process.mjs`, template mirror — process-tree runner.
- `.claude/ukit/runtime/hook-chain-runner.mjs`, template mirror — adopt runner.
- `tests/hooks/hookProcessTree.test.js` — PID-liveness regression.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | wrapper spawns long Node grandchild | after timeout neither PID is alive |
| edge | child ignores SIGTERM | SIGKILL after bounded grace; classified timeout |
| edge | child exits during race | ESRCH is harmless; no false failure |
| happy | quick child | stdout/status preserved |

## Test Files
- `tests/hooks/hookProcessTree.test.js`
- `tests/hooks/ompHookBridge.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/hookProcessTree.test.js tests/hooks/ompHookBridge.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Test records every PID and proves cleanup with `kill(pid, 0)` failure.
- [ ] Timeout result distinguishes deadline, signal, and output overflow.
- [ ] Windows path degrades explicitly without POSIX group assumptions.

## Dependencies
- TASK-015

## Interfaces
- Consumes: `runHookProcess({command,args,input,deadlineMs,maxBuffer})`.
- Produces: `{code,signal,stdout,stderr,failureKind,elapsedMs}`.

## Discussion
No test may leave a process behind; register `afterEach` cleanup before spawning.
