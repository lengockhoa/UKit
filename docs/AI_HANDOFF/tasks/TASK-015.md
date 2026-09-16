# TASK-015 — Remove synchronous work from hot hook deadlines

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H02,H05,H21

## Goal
Make hook self-deadlines enforceable by removing `execFileSync`, blocking `Atomics.wait`, and synchronous hot-path filesystem calls from deadline-scoped Node code.

## Target Files
- `.claude/hooks/vision-router.sh`, template mirror — async extractor spawn with abort.
- `.claude/hooks/verification-guard.sh`, template mirror — async lock backoff.
- `tests/handoff/cycle10/vision-router-hint.test.mjs`, `tests/hooks/autoPermissionHooks.test.js` — regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | extractor sleeps beyond 3 s | hook exits by self-deadline and child is cancelled |
| regression | verification lock contended | event loop stays live; deadline fires |
| happy | fast extractor/lock | existing routing/verification behavior preserved |
| edge | extractor malformed output | visible bounded diagnostic, exit 0 |
| edge | abort races child exit | one cleanup/result path; no unhandled rejection |

## Test Files
- `tests/handoff/cycle10/vision-router-hint.test.mjs`
- `tests/hooks/autoPermissionHooks.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/autoPermissionHooks.test.js tests/consistency/hookWatchdogCoverage.test.js
node tests/handoff/cycle10/vision-router-hint.test.mjs
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No `execFileSync` or `Atomics.wait` in these hook paths.
- [ ] 3 s deadline can preempt every awaited operation.
- [ ] All spawned processes are cleaned up.

## Dependencies
- TASK-014

## Interfaces
- Consumes: hook payload through TASK-014 transport.
- Produces: abortable async child/lock operations bounded by `UKIT_HOOK_DEADLINE_MS`.

## Discussion
This task must not change vision routing policy or verification authorization semantics.
