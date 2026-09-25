# TASK-005 — dynamicWorkflow: catch runner/fallback throws in runProgram

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`runProgram` must honor its degrade contract: a throwing `runner` becomes a failure result, a throwing `fallback` yields status `blocked` — neither escapes as an exception.

## Target Files

- `src/core/experiments/dynamicWorkflow.js` — wrap `runner(...)` (:394) → `{status:'runner-threw', failure:String(err?.message ?? err)}`; wrap `fallback(...)` (:487) → push `{taskId:null, reason:'fallback-threw'}` blocker, return `status:'blocked'`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | runner returns result, program completes | normal completion path unchanged | standard runProgram fixture |
| 2 | edge (throwing runner) | runner throws Error('boom') | treated as failure result; failure='boom' recorded; run continues to fallback path per contract | runner=()=>{throw new Error('boom')} |
| 3 | edge (throwing fallback) | fallback throws | status 'blocked', blockers[] has {taskId:null, reason:'fallback-threw'} | fallback=()=>{throw…} |
| 4 | regression | runner throw doesn't escape runProgram | runProgram resolves (no rejected promise) | fixture from #2 |

## Test Files

- `tests/core/experimentsDynamicWorkflow.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/experimentsDynamicWorkflow.test.js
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
- Produces: `runProgram({runner, fallback, …})` — resolves with `{status, blockers[]}`; adds `'runner-threw'` status and `'fallback-threw'` blocker reason (new enum values, internal).

---

## Discussion

(chưa có comment)

---
