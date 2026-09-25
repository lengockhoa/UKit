# TASK-002 — vmEngine: guard plan-file parse + continuation replay

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, FR-004, FR-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Corrupt `plans/<id>.json` must not crash `deliver`/`resume`/`state`; one torn line in continuations.jsonl must not drop ALL recovered continuations.

## Target Files

- `src/core/agentRuntime/vmEngine.js` — `ensureInst` (:421) parse → try/catch → null; `state` (:578) parse+shape guard → `VmEngineError('unknown_plan')`; continuation replay (:446) per-line try/catch.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ensureInst on valid plan file | rehydrates instance, returns plan | tmp dir with valid plan JSON |
| 2 | edge (corrupt file) | plans/<id>.json = `{invalid` | ensureInst→null; deliver→'unroutable' | corrupt plan on disk |
| 3 | edge (wrong shape) | plans/<id>.json = `42` | state() throws VmEngineError('unknown_plan') | non-object JSON on disk |
| 4 | regression | one torn continuation line | other valid continuations still reattached; torn line skipped | continuations.jsonl with valid+truncated lines |

## Test Files

- `tests/core/agentRuntime/vmEngine.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/vmFaultInjection.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `ensureInst(planInstanceId)` → `Promise<plan|null>` (null on corrupt file); `state(planInstanceId)` → `Promise<object>` or `VmEngineError('unknown_plan')`.

---

## Discussion

(chưa có comment)

---
