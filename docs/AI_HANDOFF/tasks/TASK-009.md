# TASK-009 — selectItems: auto-include filtered-out required deps

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-014, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`resolveItemOrder` throws "requires missing item" when pack/adapter filtering drops a required dep — aborting `ukit install`. Per SPEC §14: auto-include the missing dep transitively instead of throwing (deps in `requires` are hard requirements).

## Target Files

- `src/manifest/selectItems.js` — `resolveItemOrder` (:39-41, 59-83): when a `requires` dep is absent from the filtered set but present in the full manifest item set, auto-include it (transitive walk); only throw if the dep doesn't exist in the manifest at all.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | all deps selected | topological order unchanged | normal manifest |
| 2 | edge (filtered dep) | selected item requires dep filtered out by detectedPacks | dep auto-included in plan; no throw; order respects requires | manifest w/ dep in unselected pack |
| 3 | edge (transitive) | dep's dep also filtered | whole chain auto-included | A→B→C requires chain, B,C filtered |
| 4 | edge (truly missing) | requires id absent from manifest entirely | still throws with clear message (fail-closed) | requires:['nonexistent'] |
| 5 | regression | duraone-ref-* style chain on platform.full.yaml | install plan completes | real manifest subset |

## Test Files

- `tests/manifest/selectItems.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/manifest/selectItems.test.js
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
- Produces: `resolveItemOrder(selectedItems, allItemsOrItemById)` — auto-includes filtered deps; signature preserved (extend the itemById lookup to the full manifest set).

---

## Discussion

(chưa có comment)

---
