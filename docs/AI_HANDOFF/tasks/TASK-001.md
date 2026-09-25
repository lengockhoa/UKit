# TASK-001 — Deterministic runtime event pre-filter (runtimeFilter.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G3-FR01), §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/decision/runtimeFilter.js`: a pure function classifying each
runtime event/observation into a local action, a model-decision candidate,
an escalation, or ignore — with priority tier and coalesceKey. Known signals
are decided locally and must never produce a model call downstream.

## Target Files

- `src/decision/runtimeFilter.js` — new module per SPEC §4.
- `tests/decision/runtimeFilter.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | terminal event (`state.completed`/`failed`/`cancelled` envelope) → `local_transition`, priority `critical`, no coalesceKey | exact shape per SPEC §4 | G1-valid SemanticEvent fixtures |
| 2 | unit | ambiguous observation payload (unrecognized class / unparseable safePayload) → `model_decision`, priority `decision`, decisionKey set | decisionKey ∈ `runtime.*.v1` keys | event `{eventType:'operation.observation', safePayload:{class:'<unknown>'}}` |
| 3 | edge | `live_progressing`/`silent_live` observation → `local_observation`, priority `progress`, coalesceKey stable per operationId | repeated events share one key | two observations, same operationId |
| 4 | edge | `stalled`/`timeout` with spec policy `stallAction:'cancel'` → `local_action`; without policy → `model_decision` (`runtime.stall_action.v1`) | policy-driven branch, no model needed when policy explicit | same event ± policy |
| 5 | edge | permission/user-input-required signal → `escalate`, priority `critical`, never `ignore`; malformed event → `ignore` or validated reject — pin one | deterministic reject, no throw | malformed/empty event |

## Test Files

- `tests/decision/runtimeFilter.test.js`

## Verification Commands

```bash
yarn vitest run tests/decision/runtimeFilter.test.js
```

## Acceptance Criteria

- [ ] `classifyRuntimeEvent(event, policy?)` exported; pure — no I/O, no config import.
- [ ] Every eventType in the G1/G2 emitted vocabulary (state transitions + `operation.observation` classes) maps deterministically.
- [ ] Model-reachable only via `action:'model_decision'` with a registered `runtime.*.v1` decisionKey.
- [ ] No regression in `tests/decision/`; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: G1 `SemanticEvent` shape (`eventType`, `safePayload`,
  `operationId`, `seq`) from `src/core/agentRuntime/contract.js`;
  liveness class vocabulary from `src/core/agentRuntime/liveness.js`
  (`live_progressing|silent_live|stalled|exited|timeout`).
- Produces: classified item `{ action, priority, coalesceKey?, decisionKey?,
  reason }` per SPEC §4 — consumed by TASK-002 scheduler (`submit`) and
  TASK-003 (`decisionKey` → registry lookup).

---

## Discussion

(chưa có comment)

---
