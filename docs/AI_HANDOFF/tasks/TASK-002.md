# TASK-002 — Contract test matrix (RED→GREEN against TASK-001)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2, §4-5, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write `tests/core/agentRuntime/contract.test.js`: the full happy + edge matrix
for the contract validator. Runs RED against the stub/missing module first,
GREEN once TASK-001 lands (same wave — coordinate via file ownership: this
task owns only the test file).

## Target Files

- `tests/core/agentRuntime/contract.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | legal chain queued→starting→running→completed | all `{ok:true}`, terminal reached once | ordered events seq 1..3 |
| 2 | edge | invalid transition running→queued | `{ok:false,code:'invalid_transition'}` | regression attempt |
| 3 | edge | terminal re-entry completed→running / failed→running | `{ok:false,code:'terminal_reentry'}` | cycle attempt |
| 4 | edge | duplicate eventId / duplicate seq | idempotent no-op, no second terminal | same event twice |
| 5 | edge | out-of-order / future seq (gap) | `{ok:false,code:'out_of_order'}` | seq 5 after seq 2 |
| 6 | edge | unsafe retry on write/network/destructive/unknown | `{ok:false,code:'retry_unsafe'}` | each class |
| 7 | edge | retry allowed pure/read_only/idempotent_write bounded | `{ok:true}` within attempts; reject beyond bound | policy maxAttempts=3 |
| 8 | edge | malformed event (missing seq/eventId/wrong version) | `{ok:false,code}` never throws | corrupt fixtures |
| 9 | edge | stale fencing epoch rejected | `{ok:false,code:'stale_owner'}` | epoch 2 write after epoch 3 |
| 10 | edge | ambiguous side-effect → recovery_required, then explicit resolution transition | `{ok:true}` recovery_required entered; resolution to completed/failed accepted; direct retry from recovery_required rejected | op with side_effect_class:'unknown' mid-flight |

## Test Files

- `tests/core/agentRuntime/contract.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/contract.test.js
```

## Acceptance Criteria

- [ ] Every case above present and PASS (fresh run).
- [ ] RED output captured before implementation (module absent → import fail is acceptable RED).
- [ ] Reviewer APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (same wave; test file may be authored first — RED is expected until contract.js lands).

## Interfaces

- Consumes: TASK-001 exports (`validateTransition`, `validateSemanticEvent`, `validateRetry`, `isTerminal`, constants).
- Produces: `(none)`

---

## Discussion

(chưa có comment)

---
