# TASK-001 — Contract validator: states, transitions, envelope, permission, retry

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G1-FR01/02/04), §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/core/agentRuntime/contract.js`: the versioned (v1) operation
state machine, transition validator, semantic-event envelope validator, and
side-effect/retry permission rules. Pure functions, typed rejects, no I/O.

## Target Files

- `src/core/agentRuntime/contract.js` — new module, exports per SPEC §4.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

Tests live in TASK-002's file; this task's own smoke coverage is the same
suite (shared test file, disjoint ownership: src vs tests).

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `validateTransition` accepts queued→starting→running→completed | `{ok:true}` | ordered legal chain |
| 2 | edge | terminal re-entry rejected | `{ok:false,code:'terminal_reentry'}` | completed→running |
| 3 | edge | unsafe retry rejected | `{ok:false,code:'retry_unsafe'}` | sideEffectClass `write`, attempt 2 |
| 4 | edge | malformed event rejected not thrown | `{ok:false,code}` | event missing `seq` |

## Test Files

- `tests/core/agentRuntime/contract.test.js` — owned by TASK-002 (parallel wave); executor of TASK-001 may add cases only if TASK-002 not yet landed, else leave tests to TASK-002.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/contract.test.js
```

## Acceptance Criteria

- [ ] All exports in SPEC §4 implemented with frozen signatures.
- [ ] Invalid transitions, terminal re-entry, cycles, unsafe retry, stale fencing epoch → typed reject.
- [ ] `unknown` sideEffectClass → most conservative bucket.
- [ ] No regression in related suite; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads G0 capability vocabulary only as doc context.
- Produces: `CONTRACT_VERSION`, `OPERATION_STATES`, `TERMINAL_STATES`,
  `validateTransition(prev,next,ctx)` — ctx MUST carry `fencingEpoch`
  (monotonic owner epoch; stale epoch → `{ok:false,code:'stale_owner'}`),
  `validateRetry(sideEffectClass,attempt,policy)`, `isTerminal(state)` —
  consumed by TASK-003 eventStore and TASK-002 tests.

---

## Discussion

(chưa có comment)

---
