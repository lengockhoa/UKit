# TASK-004 — F-5/F-5b: withFileLock policy unification + safe stale reclaim + EXDEV

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`withFileLock` fails OPEN after 5s and runs the RMW unlocked (lost updates vs
async-lock writers), and its stale reclaim (`stat` → `rm`) can delete a
successor's live lock. Unify on fail-closed+journal, port claim+quarantine
reclaim, and fix `writeJsonAtomic` EXDEV.

## Target Files

- `templates/.claude/ukit/runtime/token-utils.mjs` — writeJsonAtomic (:63-72),
  withFileLock wait/fail-open (:122-124,:206-208), stale reclaim (:161-175),
  busy-spin (:74-78)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | withFileLock normal acquire → RMW runs, lock released | mutation committed | uncontended lock |
| 2 | edge | lock timeout → mutation skipped + drop journaled, NO unlocked write | file unchanged, journal entry exists | lock held >5s |
| 3 | edge | stale reclaim re-validates owner before rm — successor's fresh lock survives | live lock not deleted | stale-then-reacquired lock |
| 4 | regression | concurrent withFileLock writers never produce torn/lost state | RED before fix (unlocked RMW), GREEN after | two writers, one slow |

## Test Files

- `tests/hooks/tokenUtils*.test.js` or nearest existing lock test — extend; else `tests/hooks/withFileLock.test.js` new

## Verification Commands

```bash
yarn test tests/hooks/
node --check templates/.claude/ukit/runtime/token-utils.mjs
yarn test
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: claim+quarantine reclaim pattern from `async-lock.mjs:134-194` (ported, not imported — verify feasibility; importing is acceptable if clean)
- Produces: `withFileLock` keeps its signature; callers (compact-threshold.mjs, reinject-context.mjs, output-compression.mjs) must tolerate skipped mutation — executor verifies each call site

---

## Discussion

(chưa có comment)

---
