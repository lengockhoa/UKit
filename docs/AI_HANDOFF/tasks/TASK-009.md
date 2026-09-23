# TASK-009 — M04.2 delta overlays: validate, apply-as-delta, conflict, rollback

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-017, FR-018; §7 (C11)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `DeltaOverlay` (C11): narrow insert/suppress/replace-field operations over a base contract/workflow version — never a full copy — with base-version conflict handling and clean rollback. Apply only approved overlays.

## Target Files

- `src/core/memory/deltaOverlays.js` (new) — `validateOverlay`, `applyOverlay(base, overlay)`, `rollbackOverlay`, `listOverlays`; `operations[]` ∈ `insert|suppress|replace-field`; base-version mismatch → `conflict` (rebase review), never silent apply.

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | apply approved overlay to base policy | patched view reflects only the delta ops; base unchanged | base + overlay fixture |
| 2 | unit (happy) | rollback removes overlay | base policy restored exactly | applied overlay |
| 3 | edge (conflict) | overlay `baseVersion` ≠ current base | status `conflict`, NOT applied; rebase review surfaced | stale-version overlay |
| 4 | edge (shape) | overlay attempting full-workflow copy / unknown op | `validateOverlay` rejects | malformed overlay |
| 5 | edge (authority) | unapproved/disabled overlay | never applied to stable policy | disabled overlay |

## Test Files

- `tests/core/deltaOverlays.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/deltaOverlays.test.js tests/core/memoryV2.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Overlays are deltas with version/conflict checks; rollback restores base.
- [ ] Only approved+enabled overlays apply.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-008 (consumes candidate→overlay promotion shape)

## Interfaces

- Consumes: `LearningCandidate` record shape + `storeV2` API (TASK-008); `config.learning.overlays` (TASK-001).
- Produces: `validateOverlay(overlay)→{valid,errors}`, `applyOverlay(base,overlay)→patched`, `rollbackOverlay(projectRoot,overlayId)`, `listOverlays(projectRoot,{scope,enabled})`, `OVERLAY_OPS=['insert','suppress','replace-field']`.

---

## Discussion

(chưa có comment)

---
