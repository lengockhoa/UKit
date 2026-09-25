# TASK-008 — buildIndex: guard classifyArchetypes symbol-name deref

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-013
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`classifyArchetypes` calls `s.name.toLowerCase()` on symbol rows reused verbatim from a prior symbols.json — a `{name:null}` or nameless row aborts `ukit index build`. Guard the dereference.

## Target Files

- `src/index/buildIndex.js` — `classifyArchetypes` (:2411-2417): `typeof s?.name === 'string' &&` before `.toLowerCase()` (also guard `s?.type` read).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | symbols with string names | archetype classification unchanged | normal symbol rows |
| 2 | edge (name:null) | reused symbol row `{type:'x', name:null}` | no throw; row treated as non-matching | prior symbols.json with name:null |
| 3 | edge (null row) | symbols array contains `null` entry | no throw; skipped | null inside items array |
| 4 | regression | index build with corrupt prior symbols.json | build completes | seeded .cache/index/symbols.json |

## Test Files

- `tests/index/buildIndexArchetypes.test.js` — (new) cases above.

## Verification Commands

```bash
yarn vitest run tests/index/buildIndexArchetypes.test.js tests/cli/index.test.js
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
- Produces: `classifyArchetypes` tolerates `null`/`{name:null}` symbol rows — no signature change.

---

## Discussion

(chưa có comment)

---
