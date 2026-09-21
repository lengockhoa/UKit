# TASK-007 — F-10/OMP-2: omp Stop-path parity (cursor lane, dedupe, lock budget)

- Status: `ready`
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

---
