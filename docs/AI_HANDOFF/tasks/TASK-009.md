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
- 2026-09-24T01:07+07:00 · milestone: red — deltaOverlays test suite (20 tests) fails on missing module · last-green: none · files: tests/core/deltaOverlays.test.js · drift: none
- 2026-09-24T01:09+07:00 · milestone: green — validate/apply/conflict/rollback implemented; 20/20 deltaOverlays + 10/10 memoryV2 pass · last-green: yarn test tests/core/deltaOverlays.test.js tests/core/memoryV2.test.js (30 pass) · files: src/core/memory/deltaOverlays.js, tests/core/deltaOverlays.test.js · drift: none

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

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (W3T009)
SUMMARY: Implemented `src/core/memory/deltaOverlays.js` — C11 DeltaOverlay with `validateOverlay`, `applyOverlay` (typed result: applied/conflict/skipped), `registerOverlay`, `rollbackOverlay`, `listOverlays`, `overlayFromCandidate` (TASK-008 bridge), `OVERLAY_OPS`. Overlays persist as memoryV2 records (provenance `delta-overlay`); base-version/contract mismatch → `conflict` + rebase-review descriptor, persisted on the stored record when `projectRoot` is passed; only `approved`+`enabled` overlays apply; rollback expires the overlay restoring base exactly.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases covered (happy apply, rollback, conflict, shape rejection, authority) plus listOverlays filters and candidate bridge.
FILES_CHANGED:
  - src/core/memory/deltaOverlays.js: new module (validate/apply/register/rollback/list/overlayFromCandidate)
  - tests/core/deltaOverlays.test.js: new suite, 20 tests
TESTS_ADDED:
  - tests/core/deltaOverlays.test.js: applyOverlay happy path; rollbackOverlay (expire + unknown id); base-version conflict (pure + persisted); validateOverlay shape guards (unknown op, full-copy, missing field/value, identity fields, oversized delta); authority (proposed/disabled/rejected/expired/conflict skipped, stage-off inert); listOverlays filters; overlayFromCandidate bridge; exports
RED_OUTPUT: |
  FAIL  tests/core/deltaOverlays.test.js [ tests/core/deltaOverlays.test.js ]
  Error: Failed to load url ../../src/core/memory/deltaOverlays.js (resolved id: ../../src/core/memory/deltaOverlays.js) in tests/core/deltaOverlays.test.js. Does the file exist?
   ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
   Test Files  1 failed (1)
        Tests  no tests
VERIFICATION:
  command: yarn test tests/core/deltaOverlays.test.js tests/core/memoryV2.test.js
  result: 30 pass / 0 fail / exit 0
  output_excerpt: |
    $ vitest run tests/core/deltaOverlays.test.js tests/core/memoryV2.test.js
     ✓ tests/core/memoryV2.test.js (10 tests) 25ms
     ✓ tests/core/deltaOverlays.test.js (20 tests) 44ms
     Test Files  2 passed (2)
          Tests  30 passed (30)
    Done in 0.92s.
ISSUES: none — node_modules symlinked from repo root per constraints; `applyOverlay` returns a typed result object (`{status, patched?}`) rather than bare `patched` so conflict/skipped outcomes are expressible per SPEC §6 typed-outcome convention.
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:feature-implementer W3T009)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/core/deltaOverlays.test.js tests/core/memoryV2.test.js
  result: 30 pass / 0 fail (fresh run on main, exit 0)
TEST_PLAN_COVERAGE: all-followed — 5/5 task cases covered (happy apply, rollback, conflict, shape rejection, authority) plus listOverlays filters and candidate bridge; RED_OUTPUT is a real vitest module-resolution failure, acceptable for a new file.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/memory/deltaOverlays.js:346 — re-registering an overlay whose stored meta carries a `conflict` descriptor keeps the stale `meta.conflict` blob (spread preserves it while `status` is overwritten); cosmetic only, `status` remains source of truth — consider clearing `conflict` on re-register.
    - file: src/core/memory/deltaOverlays.js:406 — `overlayFromCandidate` provenance guard is loose (any record with `meta.status` set passes the first check); mitigated by the `meta.status !== 'approved'` gate — tighten to require `provenance === 'learning-candidate'` for clarity.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Correctness verified — authority gate (approved+enabled only), base-version/contract conflict → typed `conflict` + persisted rebase descriptor, never silent apply; rollback expires record restoring base exactly; prototype-pollution/depth/size guards on op paths; stage 'off' makes register/list inert while rollback stays live (documented safety path). Diff is 2 new files only — zero regression surface; storeV2 usage matches TASK-008 conventions. No lint/typecheck script exists in package.json, so verification commands are complete.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
Reason: single-model harness — the only available model is devin/swe-2, so executor and reviewer models are identical; approved 2026-09-23 for C52 (see PLAN.md §Model-Tier Guard Override). Same-model refusal waived per human approval.
