# TASK-002 — Manifest `level` field in validateManifest

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 2)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add the optional `level` field to the manifest schema so UserLevel items are a
validated, enforceable concept: user items must be `mergeStrategy: skip` and can
never be `type: link` — immutability becomes a schema guarantee, not a convention.

## Target Files

- `src/manifest/validateManifest.js` — accept optional `item.level ∈
  {'project','user'}` (default `'project'`) and optional manifest-root `level:
  'user'`; when the root level is `'user'` OR `item.level === 'user'`: require
  `mergeStrategy === 'skip'` and reject `type: 'link'` (validation errors naming the
  item index).
- `tests/manifest/validateManifest.test.js` — extend with the cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | project-level default unchanged | manifest without `level` validates exactly as before (existing tests stay green) | existing fixtures |
| 2 | edge (schema guard) | user item with overwrite strategy | `{level:'user', mergeStrategy:'overwrite_with_backup'}` → validation error naming the item | synthetic manifest |
| 3 | edge (schema guard) | user item with type link | `{level:'user', type:'link'}` → validation error | synthetic manifest |
| 4 | edge (root level) | root `level: user` applies to all items | manifest root `level:'user'` + item `mergeStrategy:'overwrite_with_backup'` → error even without item-level field | synthetic manifest |

## Test Files

- `tests/manifest/validateManifest.test.js` — extend.

## Verification Commands

```bash
yarn test tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `selectManifestItems` unchanged (user items carry `packs: ['core']`).
- [ ] No regression in manifest suites.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: manifest schema field `level` + user-level validation rules — consumed by
  TASK-009 (`platform.user.yaml` must pass these rules).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Split from the original TASK-002 draft: the validator change is the testable contract;
the manifest + template content moved to TASK-009 so each task stays inside the
target-file budget.

---
