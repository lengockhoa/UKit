# TASK-001 — Contract validator: states, transitions, envelope, permission, retry

- Status: `pending_review`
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

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Executor: feature-implementer (devin/swe-2), worktree `.worktrees/task-001`
- RED: `vitest run tests/core/agentRuntime/contract.test.js` failed pre-implementation (module absent).
- Implemented `src/core/agentRuntime/contract.js`: `CONTRACT_VERSION=1`, frozen
  `OPERATION_STATES`/`TERMINAL_STATES`, `validateTransition` (transition table,
  terminal_reentry, invalid_transition, unknown_state, stale_owner via
  `ctx.fencingEpoch`/`ownerEpoch`), `validateSemanticEvent` (envelope shape,
  bounded safePayload, typed rejects — never throws), `validateRetry`
  (auto-retryable classes only; unknown → `retry_unsafe`; `retry_exhausted`),
  `isTerminal`. Pure functions, no I/O.
- Tests: TASK-002's file had not landed → created
  `tests/core/agentRuntime/contract.test.js` (27 tests) covering all 4 required
  cases plus recovery_required resolution, cancel path, fencing epoch, and
  envelope edge cases.
- VERIFY: `../../node_modules/.bin/vitest run tests/core/agentRuntime/contract.test.js`
  → 27/27 passed. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 — same as executor; standing Model-Tier Guard Override applies (PLAN.md, OVERRIDE_APPROVED_BY: human)
- EXECUTOR_MODEL: devin/swe-2 (feature-implementer)
- VERIFICATION_RERUN: `yarn vitest run tests/core/agentRuntime/contract.test.js` → 33/33 passed (file now includes TASK-002's added cases; all green).
- FINDINGS: Transition table covers spec'd edges incl. `recovery_required` reachability and terminal-only resolution; terminal re-entry, unknown states, stale fencing epoch all typed rejects. `validateTransition` correctly mandates integer `fencingEpoch`. `validateRetry` conservative default (maxAttempts=1, unknown class → `retry_unsafe`) matches SPEC §5. `validateSemanticEvent` never throws; bounded 32KiB safePayload. Minor non-blocking: `validateEventOrder` treats reused `seq` with a new `eventId` as duplicate rather than conflict — consistent with SPEC's seq-cursor semantics and documented in JSDoc.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C63 precedent). Reviewer independently re-ran Verification Commands.
