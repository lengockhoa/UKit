# TASK-034 — Deflake intermittent hook-suite tests (C19 follow-up)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` — Addendum (mid-cycle addition, discovered by wave-boundary flake hunt 2026-09-17)

## Goal
Two intermittent failures observed in `tests/hooks/` (1 failing test in ~50% of full-directory runs, different tests each time — caught by a 4-run background hunt):
1. `tests/hooks/stateConcurrencySweep.test.js` — "keeps every concurrent route audit entry and never leaves a torn state file" fails ~1/4 runs under parallel load.
2. `tests/hooks/hookInputBounds.test.js` — "oversized payload is refused by the security guard — fail-closed, no echo" hit vitest's 20s timeout once (spawn hang under I/O contention; the repo lives on an external USB volume, so mktemp staging + 21 parallel workers occasionally starve).

Both are TEST-stability issues in the exact domain C19 hardens (intermittent hangs); the production hooks behaved correctly in every observed run.

## Target Files
- `tests/hooks/stateConcurrencySweep.test.js` — make the concurrency assertion deterministic (retry-with-backoff on torn-read flake, or serialize the audit merge under test with a bounded worker count).
- `tests/hooks/hookInputBounds.test.js` — give every `execFileSync`/spawn an explicit `timeout` (e.g. 15s) + killSignal so a starved spawn fails fast with a diagnostic instead of hanging to vitest's global 20s; where the assertion is machine-independent, keep it; consider a single bounded retry on timeout-class failures with the reason logged.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | run `yarn vitest run tests/hooks/` 5 consecutive times | 5/5 green (or only pre-documented, retried-and-passed flakes) |
| edge | oversize guard test with artificial spawn timeout injected | fails fast (<15s) with clear diagnostic, never hangs to global timeout |
| happy | existing assertions unchanged semantically | all current suites stay green |

## Test Files
- `tests/hooks/stateConcurrencySweep.test.js`
- `tests/hooks/hookInputBounds.test.js`

## Verification Commands
```bash
for i in 1 2 3 4 5; do yarn vitest run tests/hooks/stateConcurrencySweep.test.js tests/hooks/hookInputBounds.test.js || exit 1; done
yarn vitest run tests/hooks/
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] 5 consecutive hook-directory runs green on this machine.
- [ ] No spawn without an explicit timeout in the two touched test files.
- [ ] Production hook code unchanged (tests-only task).

## Dependencies
- none

## Interfaces
- none (test-only)

## Discussion
Suspected root causes, to verify during execution: (a) stateConcurrencySweep races real concurrent writers and asserts exact retention under a scheduler that the external volume occasionally perturbs; (b) hookInputBounds spawns without timeout and the guard's stdin staging can be starved past vitest's 20s global when 21 workers compete for USB I/O. If a real product bug surfaces during the hunt (e.g. the guard actually deadlocking), escalate the task size and fix the hook — do not paper over it.
