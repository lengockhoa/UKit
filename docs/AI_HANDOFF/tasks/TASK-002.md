# TASK-002 — G4 VM: event-driven engine with durable cursor + idempotent consume

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G4-FR03/04/05/06, §4, §5, §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`createVmEngine({ dir, now?, classifyFn?, startFn?, hooks? })`:
`start` registers cursor+continuations before first node activation;
`deliver` consumes via `consumeContinuation` (idempotent), applies the
deterministic per-node transition table — zero classifyFn calls for
routine known-node events; `resume` replays journals to rebuild state
and marks ambiguous crash windows `recovery_required`. All persistence
through G1 `eventStore` primitives + guarded plan state files under
`agent-runtime/plans/`.

## Target Files

- `src/core/agentRuntime/vmEngine.js` — new module.
- `tests/core/agentRuntime/vmEngine.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | start() on a literal ValidatedPlan (per SPEC §4 shape) → continuations registered before any `startFn` call (spy ordering) | register-before-start structural; plan status `running` | frozen plan fixture + tmp dir |
| 2 | unit | routine sequence: deliver `completed` event → next node activated → terminal COMPLETE | transition order per spec; `classifyFn` spy = 0 calls (no external poll) | 3-node linear plan fixture |
| 3 | edge | duplicate `eventId` re-delivery | `{ consumed:false, code:'duplicate' }` (or equivalent typed no-op); startFn spy unchanged (no second side-effect) | after test-2 state |
| 4 | edge | event with seq < cursor → `out_of_order`; undeclared outcome on non-idempotent node → node+plan `recovery_required` with `recoveryReason`, zero retry | typed code; no replay | seq-fixture + RUN node `sideEffectClass:'write'` |
| 5 | edge | BRANCH node routes on typed `safePayload` field; unknown branch value → `recovery_required` (never guess) | correct dep activation / fail-closed | 4-node plan with BRANCH |
| 6 | edge | cancel mid-plan → dependents `cancelled`, consumed continuations stay consumed; `close()` flushes nothing pending | state fold correct | running plan fixture |
| 7 | edge | `classifyFn` absent + unclassifiable event → ESCALATE path (terminal-record); classifyFn present → its verdict honored | no throw; deterministic | unclassified event fixture |

## Test Files

- `tests/core/agentRuntime/vmEngine.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/vmEngine.test.js
yarn vitest run tests/core/agentRuntime/   # regression over G1 eventStore/contract
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] Routine known-node transitions: classifyFn spy = 0 (no external poll).
- [ ] Idempotent consume proven: duplicate → no second transition/second startFn.
- [ ] Ambiguous/non-idempotent outcome → `recovery_required`, never auto-replay.
- [ ] Journal replay is source of truth; plan state file is a rebuildable cache.
- [ ] No regression in `tests/core/agentRuntime/`; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none) — parallel with TASK-001; consumes the **frozen SPEC §4
  ValidatedPlan shape only** (literal fixtures); MUST NOT import
  `planCompiler.js` so the wave stays disjoint.

## Interfaces

- Consumes: `registerContinuation`, `consumeContinuation`,
  `appendEvent`, `readJournal`, `writeOperationState`,
  `deriveOperationState`, `recoverContinuations` from
  `src/core/agentRuntime/eventStore.js`; `OPERATION_STATES`,
  `isTerminal`, `validateTransition`, `validateSemanticEvent`,
  `validateEventOrder`, `SIDE_EFFECT_CLASSES`, `validateRetry` from
  `contract.js` — all read-only, files unchanged. ValidatedPlan shape
  per `docs/AI_HANDOFF/SPEC.md` §4.
- Produces: `createVmEngine(opts) → VmEngine` with
  `start/deliver/resume/state/close` per SPEC §4 — exercised by
  TASK-003 fault injection; gated by `decisionRuntime.vm` flag wired
  in TASK-004 (this module reads no config itself; wiring is host-side).

---

## Discussion

(chưa có comment)

---
