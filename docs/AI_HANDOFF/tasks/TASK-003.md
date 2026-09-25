# TASK-003 — G4 VM: crash/fault-injection pass over the composed path

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W2, §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5, §6, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Exercise the **real composed path** — `compilePlan` → `createVmEngine`
→ `start` → `deliver`/`resume` — through the full SPEC §5 fault
matrix using injected `hooks` at the register/event-append/consume/
state-write boundaries. This is the cycle's crash-injection proof:
no mocks of the VM itself.

## Target Files

- `tests/core/agentRuntime/vmFaultInjection.test.js` — new test file
  (no source changes expected; if a crash window exposes a real bug,
  fix belongs to vmEngine/planCompiler and this task coordinates via
  Discussion + a blocking note, per wave rules).

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | compiled 3-node plan runs to COMPLETE via real deliver() calls | end-to-end green; transition order per spec | real compilePlan + tmp dir |
| 2 | edge | crash after continuation registered, before event (drop vmEngine instance, rebuild, `resume()`) | node `waiting/queued`, not replayed, not lost; `startFn` spy = 0 after resume | injected hooks boundary |
| 3 | edge | crash after event appended, before consume commit (hook throws mid-consume) | `resume()` re-consumes idempotently via `consumptionKey` → exactly one transition | per SPEC §5 row 4 |
| 4 | edge | crash after consume, before plan-state write | `resume()` derives node state from journal replay; state file is cache-only | per SPEC §5 row 5 |
| 5 | edge | duplicate + out-of-order delivery interleaved with crash | typed no-ops; zero second side-effects across resume boundary | combined dup/OOO/crash fixture |
| 6 | edge | injected corrupt/truncated journal tail | resume fails closed (`recovery_required` or typed corrupt code); never replays a non-idempotent node | truncated-tail fixture (G1 parity) |

## Test Files

- `tests/core/agentRuntime/vmFaultInjection.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/vmFaultInjection.test.js
yarn test   # wave boundary (TASK-003 is the last G4 gate)
```

## Acceptance Criteria

- [ ] Every SPEC §5 row exercised and PASS over the real composed path.
- [ ] No crash window produces a second side-effecting `startFn` call.
- [ ] Ambiguous windows → `recovery_required`/typed fail-closed, never silent replay.
- [ ] `yarn test` green at wave boundary; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (planCompiler) must be `done`/`approved` — real compiled plans required.
- TASK-002 (vmEngine) must be `done`/`approved` — fault suite exercises it.

## Interfaces

- Consumes: `compilePlan` (SPEC §4) from TASK-001; `createVmEngine`
  `{ start, deliver, resume, state, close }` + injected `hooks` seam
  (boundary names: `beforeWrite`, `afterEventAppend`,
  `beforeConsumeCommit` — as exposed by G1 `eventStore` opts) from
  TASK-002.
- Produces: `(none)` — proof task; its green suite IS the G4 gate
  evidence for C66 acceptance §7.

---

## Discussion

(chưa có comment)

---
