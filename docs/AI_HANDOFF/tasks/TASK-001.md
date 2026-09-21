# TASK-001 — CX-8: atomic + locked route-state/route-audit writes

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S1
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`route-task.mjs` (codex-invoked) writes shared `skill-router-state.json` and
`route-audit.json` unlocked and non-atomically — torn reads and lost updates
against the locked claude/omp writers. Make both writes atomic (tmp+rename) and
serialized under the established file-lock protocol.

## Target Files

- `templates/.claude/ukit/index/route-task.mjs` — state write (~:993-995) and
  route-audit RMW+write (~:3820-3861)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | state write produces valid complete JSON | file parses, all fields present | invoke the write path |
| 2 | edge | concurrent writers do not lose updates | both writers' changes present after both complete | two overlapping write calls |
| 3 | regression | no bare `fs.writeFile` on state/audit paths; tmp+rename used | RED before fix (grep/behavior), GREEN after | pre-fix code |

## Test Files

- `tests/index/routeTaskAtomicWrites.test.js` — new file (match tests/index/ conventions)

## Verification Commands

```bash
yarn test tests/index/routeTaskAtomicWrites.test.js
node --check templates/.claude/ukit/index/route-task.mjs
yarn test tests/index/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: existing lock helper — `withFileLock` from `templates/.claude/ukit/runtime/token-utils.mjs` (or the owner-token lock used by skill-router.sh writers; executor verifies actual import path)
- Produces: (none)

---

## Discussion

(chưa có comment)

---
