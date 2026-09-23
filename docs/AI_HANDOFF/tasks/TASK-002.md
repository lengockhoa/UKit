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

- 2026-09-23T12:00Z · milestone: level-field-validation · last-green: vitest validateManifest+selectItems 61/61 pass · files: src/manifest/validateManifest.js, tests/manifest/validateManifest.test.js · drift: none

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT002
SUMMARY: Added optional `level` field to manifest schema — root `level: 'user'` and item `level ∈ {'project','user'}` (default 'project'); user-level items must be `mergeStrategy: 'skip'` and must not be `type: 'link'`, with errors naming the item index.
TEST_PLAN_FOLLOWED: task §Test Cases (all 4 cases covered, plus accept-path and invalid-level cases)
FILES_CHANGED:
  - src/manifest/validateManifest.js: VALID_ITEM_LEVELS set; root `level` check ('user' only when provided); per-item `level` validation; user-level guards (skip-only, no link)
  - tests/manifest/validateManifest.test.js: new `level field (TASK-002)` describe — 8 tests
TESTS_ADDED:
  - tests/manifest/validateManifest.test.js: keeps project-level default; accepts explicit item level project; rejects invalid item level; rejects invalid root level; rejects user item with overwrite_with_backup; rejects user item with type link; applies root level user to items without item-level field; accepts a valid user-level manifest
RED_OUTPUT: |
  FAIL  tests/manifest/validateManifest.test.js > validateManifest > level field (TASK-002) > rejects user item with type link
  AssertionError: expected true to be false // Object.is equality
  FAIL  ... > applies root level user to items without item-level field
  AssertionError: expected true to be false // Object.is equality
  Test Files  1 failed (1)
       Tests  5 failed | 33 passed (38)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js
  result: 61 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/manifest/validateManifest.test.js (38 tests) 147ms
    ✓ tests/manifest/selectItems.test.js (23 tests) 168ms
    Test Files  2 passed (2)
         Tests  61 passed (61)
ISSUES: worktree has no node_modules — ran vitest via ../../node_modules/.bin/vitest (equivalent to `yarn test`); root `level` restricted to 'user' per task wording ("optional manifest-root `level: 'user'`")
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; equals reviewer model — gateway binds all tiers, isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: yarn test tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js
  result: 61 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 4/4 required cases (default unchanged, user+overwrite rejected, user+link rejected, root-level-user inheritance) plus accept-path and invalid-level cases; RED_OUTPUT contains real assertion failures
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/manifest/validateManifest.js:103-110 — a user-level `type:'link'` item emits two errors (no-link + mergeStrategy-must-be-skip) since link items carry no mergeStrategy; harmless noise, both constraints genuinely violated
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor model == reviewer model (devin/swe-2) — treated as executor-model-unverified per R2 'unknown' row; human please confirm before merge. Root `level` restricted to 'user' matches task wording ("optional manifest-root `level: 'user'`").

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
