# TASK-001 — Deterministic runtime event pre-filter (runtimeFilter.js)

- Status: `pending_review`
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

---

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- FILES: `src/decision/runtimeFilter.js` (new), `tests/decision/runtimeFilter.test.js` (new, 26 tests)
- RED: vitest failed on missing module before implementation.
- VERIFY: `yarn vitest run tests/decision/runtimeFilter.test.js` → 26/26 pass; `yarn vitest run tests/decision` → 97/97 pass, no regression.
- NOTES: permission/user-input/authorization signals detected via eventType or `safePayload.class` → `escalate`/critical. `exited` observation → `local_observation`/critical (terminal-adjacent, never dropped). `stalled`/`timeout`: explicit `policy.stallAction` → `local_action`/critical; absent → `model_decision` `runtime.stall_action.v1`. Other ambiguities → `runtime.wake_needed.v1`. Malformed event (non-object / missing or non-string eventType) → deterministic `ignore`, no throw. Pure module: only imports TERMINAL_STATES + LIVENESS_CLASSES vocabularies. Changes left uncommitted.

---

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override on record — PLAN.md §Model-Tier Guard Override, human-approved, single-model host)
- VERDICT: APPROVED
- VERIFICATION_RERUN: `yarn vitest run tests/decision/runtimeFilter.test.js` → 26/26 pass (re-run 2026-09-25)
- NOTES: Spec contract honored — pure module (only vocabulary imports: TERMINAL_STATES, LIVENESS_CLASSES; no I/O/config/gateway). Full emitted vocabulary coverage: `operation.transition` (terminal→critical local_transition; non-terminal incl. recovery_required→local, never model) and `operation.observation` (live_progressing/silent_live→coalescible progress keyed per operationId+class; stalled/timeout→policy `stallAction` local_action else model_decision `runtime.stall_action.v1`; exited→critical local_observation, never dropped; unknown class→model_decision `runtime.wake_needed.v1`). Model-reachable only via registered `runtime.*.v1` keys — both `stall_action` and `wake_needed` documented as registered in registry.js. Malformed events → deterministic `ignore`, no throw. Escalation regexes cover eventType and payload-class channels, never coalesced. Tests pin exact acceptance criteria incl. coalesceKey stability across seq/eventId. No blocking issues.
- BLOCKING: none

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C65 precedent). Reviewer independently re-ran Verification Commands.
