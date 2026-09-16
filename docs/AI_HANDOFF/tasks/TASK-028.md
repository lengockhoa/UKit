# TASK-028 — Replace blocking lock waits with abortable backoff

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H20,H21

## Goal
Provide one async lock utility whose acquisition budget fits inside the hook deadline and never blocks the event loop with `Atomics.wait`.

## Target Files
- `.claude/ukit/runtime/async-lock.mjs`, template mirror — mkdir lock, owner, stale reclaim, jittered backoff.
- `.claude/hooks/auto-allow-bash.sh`, `.claude/hooks/verification-guard.sh`, mirrors — adopt utility.
- `tests/hooks/asyncLock.test.js` — timing/ownership tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | lock held for 5 s under 8 s hook | acquisition exits at short configured slice; timer remains live |
| happy | uncontended lock | callback runs once and lock directory is removed |
| edge | stale owner PID/token | reclaim only after validated stale threshold |
| edge | abort while sleeping | immediate cancellation and no lock ownership leak |
| concurrency | 16 contenders | exactly one owner at a time |

## Test Files
- `tests/hooks/asyncLock.test.js`
- `tests/hooks/autoPermissionHooks.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/autoPermissionHooks.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No `Atomics.wait` in hook lock code.
- [ ] Lock budget derives from remaining hook deadline with reserve for cleanup.
- [ ] Timeout returns a policy-specific result; never runs mutation unlocked.

## Dependencies
- TASK-015

## Interfaces
- Consumes: `withAsyncLock(path,{signal,deadlineMs,staleMs},fn)`.
- Produces: fn result or typed busy/abort outcome.

## Discussion
Sensitive permission mutation remains fail-closed; liveness work must not authorize a command after lock failure.
