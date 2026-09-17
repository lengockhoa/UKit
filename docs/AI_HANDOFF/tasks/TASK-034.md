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

Update 2026-09-17 (from TASK-019 executor): a THIRD flake observed — the pre-existing TASK-014 oversize refuse-path hung once in 25 runs on main (spawn starved, not telemetry-related). Same fix class as (b): every spawn in these tests gets an explicit timeout + killSignal so a starved spawn fails fast. Cover it in the same sweep.

Update 2026-09-17 (executor): RED confirmed pre-fix — 2/5 quick runs of the two target files failed, caught failure was the predicted torn-read signature: `AssertionError: expected 15 to be 16` at the `distinctKeys.size` assertion in stateConcurrencySweep.test.js (lost audit entry under lock-wait expiry). This is NOT a product bug: `skill-router.sh`'s `withStateLock` documents the unlocked fail-open merge as intentional advisory behaviour when the 5s lock wait expires; under USB I/O contention that path loses updates. Fixed in test scope only (bounded retry with logged reason, clean-sandbox reset between attempts). No product code touched.

Update 2026-09-17 (executor) — pre-existing full-directory failures found during verification, OUT OF SCOPE, not caused by this task (diff vs a1361af touches only the two target test files + this task doc):
1. `tests/hooks/contextWindowGuard.test.js` (4 tests) and `tests/hooks/autoPermissionHooks.test.js` (1 test) fail DETERMINISTICALLY in isolation on the MAIN repo checkout at a1361af — verified by running the same three files from the main root. Likely fallout from the TASK-031 (context capacity negotiation) wave-5 copy-back that is HEAD. Needs its own task / the TASK-031 lane.
2. `tests/hooks/ompHookBridge.test.js > live/template bridge parity` fails only inside fresh worktrees: `.omp/hooks/pre/ukit-bridge.js` is untracked, so a worktree never has the live bridge. Environmental, pre-existing for any worktree run; passes on main.
Consequence: `yarn vitest run tests/hooks/` cannot be 5/5 green on this machine until (1) is fixed by its owning lane; TASK-034's own acceptance (5 consecutive runs of the two target files + bounded-spawn sweep) is green.

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: reproduction attempted, intermittent (2/5 pre-fix runs red). Caught failure:
```
FAIL  tests/hooks/stateConcurrencySweep.test.js > skill-router state concurrency (atomic writes + locked audit merge) > keeps every concurrent route audit entry and never leaves a torn state file
AssertionError: expected 15 to be 16 // Object.is equality
 ❯ tests/hooks/stateConcurrencySweep.test.js:128:31
    127|     const distinctKeys = new Set(audit.entries.map((entry) => entry?.requestKey));
    128|     expect(distinctKeys.size).toBe(prompts.length);
```
hookInputBounds oversize-refusal itself stayed green in the captured runs (its flake is the documented 1-in-many spawn starvation); the fail-fast fix for that class was separately proven with a throwaway ETIMEDOUT probe (starved spawn returned in 3004ms with `error.code: ETIMEDOUT, signal: SIGKILL, status: null` at a 3s cap — same mechanism as the 15s guard cap, no hang to the global timeout).
Verification Output:
5 consecutive runs of the two target files (from main repo root, `yarn vitest run --root .worktrees/task-034 tests/hooks/stateConcurrencySweep.test.js tests/hooks/hookInputBounds.test.js`):
```
RUN 1: Test Files  2 passed (2)   Tests  15 passed (15)   Duration  711ms
RUN 2: Test Files  2 passed (2)   Tests  15 passed (15)   Duration  626ms
RUN 3: Test Files  2 passed (2)   Tests  15 passed (15)   Duration  726ms
RUN 4: Test Files  2 passed (2)   Tests  15 passed (15)   Duration  639ms
RUN 5: Test Files  2 passed (2)   Tests  15 passed (15)   Duration  15.66s
  RUN 5 detail: oversized payload ... fail-closed, no echo 15097ms — a contended guard
  spawn ran to the new 15s bound and completed instead of hanging to the global timeout.
```
Full tests/hooks/ directory run: `Test Files  3 failed | 22 passed (25)` / `Tests  6 failed | 525 passed (531)` — BOTH target files green in every full-directory run. All 6 failures are outside the Target Files and pre-existing: contextWindowGuard x4 + autoPermissionHooks x1 fail deterministically in isolation on the MAIN repo at a1361af (likely TASK-031 copy-back fallout), and ompHookBridge parity fails only in fresh worktrees because `.omp/` is untracked (passes on main). Evidence in Discussion. Per scope rules I did not touch those files.
Status: PASS
Note: none within scope. Out-of-scope pre-existing failures documented in Discussion for the orchestrator to route (TASK-031 lane / new task; worktree .omp parity is environmental).
