# TASK-007 — F-10/OMP-2: omp Stop-path parity (cursor lane, dedupe, lock budget)

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

omp `session_stop` lacks three protections Claude's stop-coordinator has: the
handoff-cursor lane (a stale non-done RUN.md bounces Claude sessions but is
invisible on omp), the double-Stop dedupe window, and the 600ms lock budget.
Port all three so identical repo state behaves identically on both engines.

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` — runSessionStop (:861-977)

## Progress

- 2026-09-21T22:05:00+07:00 · milestone: green — last-green: 8/8 TASK-007 tests + 110/111 ompHookBridge (1 env ENOENT) · files: templates/.omp/hooks/pre/ukit-bridge.js, templates/.claude/ukit/runtime/stop-coordinator.mjs, tests/hooks/ompHookBridge.test.js · drift: stop-coordinator.mjs exports LOCK_BUDGET_MS + alreadyCoordinatedThisStop for bridge reuse (S7 "mirror semantics"); test file is the declared §Test Files target

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | RUN.md Phase ∉ {done,blocked} → omp session_stop blocks with cursor Next: | block decision carrying Next: | RUN.md Phase: I3 fixture |
| 2 | edge | two session_stop events in the dedupe window → one continuation burned | counter +1 not +2 | double-stop payload |
| 3 | edge | nested task-agent session_stop (no/foreign session id) does not poison parent ledger | parent session state untouched | child-agent stop payload |
| 4 | regression | RUN.md Phase: done → omp stop passes freely | RED before fix (no cursor lane), GREEN after | done-phase fixture |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — extend

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
node --check templates/.omp/hooks/pre/ukit-bridge.js
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- TASK-003 (shares `templates/.omp/hooks/pre/ukit-bridge.js`; reuses its
  lock-budget + always-advancing breaker semantics)

## Interfaces

- Consumes: `stop-coordinator.mjs` semantics — cursor check (:486-541), dedupe
  (:596-601), LOCK_BUDGET_MS (:171); TASK-003's breaker fixes
- Produces: (none)

---

## Discussion

(chưa có comment)

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: other (Oh My Pi)
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec007
SUMMARY: Ported the three missing stop-coordinator protections into omp `runSessionStop`: the handoff-cursor lane (RUN.md Phase ∉ {done,blocked} blocks with the cursor's Next:, bounded by the always-advancing stopGateMaxStalledBlocks breaker), the 2s double-Stop dedupe window (one logical stop burns exactly one continuation), and the 600ms lock budget on ledger bookkeeping. Session identity on the stop path is now event-only — a nested/foreign session_stop without session_id no longer inherits the parent session via the context fallback, so it cannot poison the parent ledger. The coordinator's own evaluators are reused (evaluateHandoffCursor, alreadyCoordinatedThisStop, DEDUPE_WINDOW_MS, LOCK_BUDGET_MS) through a lazy import that scrubs UKIT_HOOK_DEADLINE_MS so the module's process.exit self-deadline can never arm inside the long-lived omp host.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented plus 4 supporting edge tests (Phase: blocked release, absent RUN.md, breaker release, moved-cursor streak reset)
FILES_CHANGED:
  - templates/.omp/hooks/pre/ukit-bridge.js: runSessionStop rewritten — event-only session identity, dedupe skip, handoff-cursor lane with coordinator merge order (completion block > handoff block; losing block rides as provenance suffix), 600ms deadlineMs on markNotified/incrementContinuation, advisory systemMessage surfaced via display:true nextTurn; added loadStopCoordinatorModule() env-scrubbed lazy import + STOP_GATE_LOCK_BUDGET_MS/HANDOFF_PROVENANCE_PREFIX constants
  - templates/.claude/ukit/runtime/stop-coordinator.mjs: exported LOCK_BUDGET_MS and alreadyCoordinatedThisStop (drift from §Target Files — required so the bridge reuses the coordinator's own dedupe/budget semantics and shares .ukit/storage/cache/stop-coordinator/state.json byte-identically)
  - tests/hooks/ompHookBridge.test.js: +8 TASK-007 tests; existing multi-stop tests (TASK-003 crash streak, TASK-004 case 8, reentrant valve ×3, TASK-024 ×3) given spaced `now` values so each models a distinct logical stop outside the dedupe window
TESTS_ADDED:
  - tests/hooks/ompHookBridge.test.js: "case 1: RUN.md Phase not in {done,blocked} blocks with the cursor Next:", "case 4 (regression): RUN.md Phase: done releases the stop freely", "RUN.md Phase: blocked releases the stop freely", "an absent RUN.md leaves the stop path untouched", "the stalled-block breaker releases after stopGateMaxStalledBlocks identical bounces", "a moved cursor resets the stall streak", "case 2: two session_stop events inside the dedupe window burn one continuation", "case 3: a nested task-agent stop without session identity leaves the parent ledger untouched"
RED_OUTPUT: |
  × TASK-007: omp session_stop handoff-cursor lane > case 1: RUN.md Phase not in {done, blocked} blocks with the cursor Next: 12ms
  × TASK-007: omp session_stop handoff-cursor lane > the stalled-block breaker releases after stopGateMaxStalledBlocks identical bounces 1ms
  × TASK-007: omp session_stop handoff-cursor lane > a moved cursor resets the stall streak 4ms
  × TASK-007: omp session_stop dedupe window and nested-agent ledger isolation > case 2: two session_stop events inside the dedupe window burn one continuation 7ms
  × TASK-007: omp session_stop dedupe window and nested-agent ledger isolation > case 3: a nested task-agent stop without session identity leaves the parent ledger untouched 3ms
  Tests 5 failed | 3 passed | 103 skipped (111)
VERIFICATION:
  command: node_modules/.bin/vitest run tests/hooks/ompHookBridge.test.js -t "TASK-007" (worktree: .worktrees/task-007, node_modules symlinked from main)
  result: 8 pass / 0 fail
  output_excerpt: |
    ✓ tests/hooks/ompHookBridge.test.js (111 tests | 103 skipped) 34ms
    Tests  8 passed | 103 skipped (111)
  command: node --check templates/.omp/hooks/pre/ukit-bridge.js && node --check templates/.claude/ukit/runtime/stop-coordinator.mjs
  result: exit 0 (both files parse)
  command: node_modules/.bin/vitest run tests/hooks/ompHookBridge.test.js
  result: 110 pass / 1 fail — sole failure is "live/template bridge parity" ENOENT on .omp/hooks/pre/ukit-bridge.js (gitignored installed mirror absent in worktrees; known environmental condition per run constraints)
  command: node_modules/.bin/vitest run tests/hooks/
  result: 974 pass / 22 fail — all 22 are environmental: ENOENT on gitignored live mirrors (.claude/hooks/*, .claude/settings.json, .omp bridge) or tests that spawn/compare against those missing mirrors; zero non-environmental failures
ISSUES: none — note: dedupe marks lastStop on every event including blocked ones (coordinator parity); tests that model distinct logical stops must pass spaced `now` values
HANDOFF_TO_REVIEWER: yes — STATUS DONE, all named acceptance criteria met
NEXT: ready for review

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (same-model review permitted — PLAN.md §Model-Tier Guard Override, human-approved, C43 scope)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn test tests/hooks/ompHookBridge.test.js
  result: 112 pass / 0 fail (main checkout — the executor's 1 worktree ENOENT does not reproduce; installed mirror present)
  command: node --check templates/.omp/hooks/pre/ukit-bridge.js && node --check templates/.claude/ukit/runtime/stop-coordinator.mjs
  result: exit 0
  command: yarn test tests/hooks/
  result: 1010 pass / 0 fail across 52 files (executor's 22 worktree env failures do not reproduce on main)
TEST_PLAN_COVERAGE: all-followed — 4/4 named cases implemented with real assertions (block carries Next:+Phase; dedupe burns exactly 1 continuation via on-disk ledger read; nested stop leaves parent continuationCount=0; done-phase releases) + 4 supporting edge tests (blocked release, absent RUN.md, breaker release, moved-cursor reset). RED_OUTPUT contains real vitest failure output (5 failed/3 passed).
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: templates/.omp/hooks/pre/ukit-bridge.js:909 — STOP_GATE_LOCK_BUDGET_MS=600 literal duplicates the coordinator's exported LOCK_BUDGET_MS; drift risk if the budget changes. Unavoidable as a param default before the lazy import resolves, but call sites could prefer coordinator.LOCK_BUDGET_MS when the module loaded.
    - file: templates/.omp/hooks/pre/ukit-bridge.js:910 — HANDOFF_PROVENANCE_PREFIX literal duplicates stop-coordinator.mjs:175, which this task left unexported while exporting LOCK_BUDGET_MS/alreadyCoordinatedThisStop. Export it too so the provenance string cannot diverge between engines.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Parity verified line-by-line against coordinateStopDecisions (merge order: fail-closed > completion block > handoff block > release, losing handoff block rides as provenance suffix), alreadyCoordinatedThisStop (same sessionKey chain, marks lastStop on every event incl. blocked — coordinator parity), and evaluateHandoffCursor (same state file, always-advancing breaker). Event-only session identity correctly fixes nested-stop ledger poisoning; env-scrubbed lazy import is required (module arms a self-deadline on UKIT_HOOK_DEADLINE_MS at top level). Case 4 was GREEN pre-fix (a free pass cannot fail without the lane) — it guards the new lane against over-blocking, consistent with its regression intent. No lint/typecheck script exists in package.json, so verification commands are complete.
