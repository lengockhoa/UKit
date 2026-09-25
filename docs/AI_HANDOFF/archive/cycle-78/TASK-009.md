# TASK-009 — selectItems: auto-include filtered-out required deps

- Status: `pending_review`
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

- 2026-09-25T18:52:40 · milestone: selectItems-auto-include-filtered-deps · last-green: tests/manifest/selectItems.test.js 28/28 pass; related suites 127/127 · files: src/manifest/selectItems.js, tests/manifest/selectItems.test.js · drift: none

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

- [x] Mọi test ở §Test Cases PASS. (28/28)
- [x] Không regression ở suite liên quan. (127/127 — buildPlan, applyPlan, validateManifest, userManifest, ownerPreservation, uninstall)
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [x] Docs/CHANGELOG cập nhật nếu user-facing. (N/A — internal crash fix; see Executor Report)

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `resolveItemOrder(selectedItems, allItemsOrItemById)` — auto-includes filtered deps; signature preserved (extend the itemById lookup to the full manifest set).

---

## Discussion

(chưa có comment)

---

## Executor Report

- Status: PASS
- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Exec009 (feature-implementer)
- FILES_CHANGED:
  - `src/manifest/selectItems.js` — `resolveItemOrder(items, allItems)` now builds its `itemById` lookup from the full manifest set (passed as `items` from `selectManifestItems`); required deps filtered out by pack/adapter selection are visited and auto-included transitively. Only deps absent from the manifest entirely still throw. Signature of `selectManifestItems` unchanged.
  - `tests/manifest/selectItems.test.js` — +5 tests (filtered dep auto-include, transitive chain, truly-missing still throws, cycle through auto-included items, real-manifest `duraone`-only regression).

### RED_OUTPUT (before fix — ../../node_modules/.bin/vitest run tests/manifest/selectItems.test.js)

```
FAIL  ... > filtered-out required deps — auto-include (TASK-009) > auto-includes a dependency filtered out by pack selection
  Error: Manifest item app requires missing item: dep
FAIL  ... > filtered-out required deps — auto-include (TASK-009) > auto-includes the whole transitive dep chain
  Error: Manifest item a requires missing item: b
FAIL  ... > filtered-out required deps — auto-include (TASK-009) > still detects cycles through auto-included items
  AssertionError: expected to throw /cycle/i but got 'Manifest item a requires missing item: b'
FAIL  ... > real manifest — duraone-only pack selection (TASK-009 regression) > completes the install plan with required deps auto-included
  Error: Manifest item duraone-skill requires missing item: core-skill-delivery
   ❯ visit src/manifest/selectItems.js:41:15
   ❯ resolveItemOrder src/manifest/selectItems.js:53:5
Test Files  1 failed (1)
Tests  4 failed | 24 passed (28)
```

Real-manifest reproduction confirmed at RED: `detectedPacks:['duraone']` selects `duraone-skill` (pack `duraone`) but drops its hard dep `core-skill-delivery` (pack `core`) → crash aborting the install plan — the exact FR-014 bug.

### Verification Output (after fix — ../../node_modules/.bin/vitest run tests/manifest/selectItems.test.js)

```
 ✓ tests/manifest/selectItems.test.js (28 tests) 101ms
 Test Files  1 passed (1)
      Tests  28 passed (28)
```

### Related-suite regression check

`../../node_modules/.bin/vitest run tests/core/buildPlan.test.js tests/core/applyPlan.test.js tests/manifest/validateManifest.test.js tests/manifest/userManifest.test.js tests/integration/ownerPreservation.test.js tests/core/uninstall.test.js`

```
 Test Files  6 passed (6)
      Tests  127 passed (127)
```

### Notes

- `requires` semantics preserved end-to-end: topological order still holds for auto-included deps (`core-skill-delivery` precedes `duraone-skill`), cycle detection still throws (proven through auto-included items), and `requires:['nonexistent']` still fails closed.
- Milestone commit `4830421d` on `handoff/task-009` covers src/test files; this task-file update follows as a second commit.
- Docs/CHANGELOG: not updated — bugfix restores documented `requires` contract; release notes are consolidated per cycle (prior waves did not touch CHANGELOG either).

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/manifest/selectItems.test.js
  result: 28 pass / 0 fail (plus related suites: 127 pass / 0 fail across buildPlan, applyPlan, validateManifest, userManifest, ownerPreservation, uninstall)
TEST_PLAN_COVERAGE: all-followed — happy path, filtered-dep auto-include, transitive chain, truly-missing fail-closed, real-manifest duraone regression; cycle-through-auto-included added beyond §4 minimum
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Single-model host — PLAN.md Model-Tier Guard Override applies (executor==reviewer expected). Diff is a 2-line surgical change: itemById built from full manifest set, `allItems ?? items` keeps the private signature backward compatible. Real-manifest check confirms the only edge case (docx-ooxml-link requires enabledByDefault:false docx-skill) resolves per spec §14 — hard requires wins over default-disable, consistent with "install completeness beats minimalism". RED_OUTPUT contains genuine failing-test output, not claims.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
