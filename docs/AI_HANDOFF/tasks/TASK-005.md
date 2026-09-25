# TASK-005 — index: safeItems on impact lane + EXCLUDED_DIR_NAMES on changed-hints (C79-06/15)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, FR-015
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Two index-consumer bugs: (a) `resolveImpactContext` derefs raw artifact `items` — null/non-object rows throw TypeError (`item.filePath`), C78's `safeItems` hardening never reached this lane; (b) `resolveChangedHintUpdates` upserts bypass `EXCLUDED_DIR_NAMES` — `node_modules/`, `.cache/` hinted paths enter the index → phantom hits + perpetual "stale" → full rebuild every refresh.

## Target Files

- `src/index/impactContext.js:97-98,149` — route `callsArtifact.items`, `importsArtifact.items`, `filesArtifact.items` through a `safeItems` filter (object rows only; mirrors C78 FR-010 `queryIndex.js` contract).
- `src/index/buildIndex.js:696-752` — in `resolveChangedHintUpdates`, skip upserts/removals whose relative path contains an `EXCLUDED_DIR_NAMES` segment (predicate identical to `collectGitTrackedFiles:2132`).
- `.claude/ukit/index/lib/index-core.mjs` + `template_project/.claude/ukit/index/lib/index-core.mjs` — BOTH twins, identical edits at the bundled copies (`resolveImpactContext` ~:4304, `resolveChangedHintUpdates` ~:671-754). Twins byte-identical today — keep them so.

## Progress

- 2026-09-25T22:40:06+0700 · milestone: safeItems-impact-lane+excluded-dir-hints · last-green: 43/43 vitest (impactContext 6, indexIncrementalRefresh 15, indexCoreParity 22) + 109 adjacent index tests · files: src/index/impactContext.js, src/index/buildIndex.js, template_project/.claude/ukit/index/lib/index-core.mjs, tests/index/impactContext.test.js, tests/index/indexIncrementalRefresh.test.js · drift: .claude/ukit/index/lib/index-core.mjs absent from worktree (gitignored) — synced byte-identical copy into worktree .claude/ and main-repo .claude/ to satisfy the twin-identity criterion

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | impact context on clean artifacts | context resolved with callers/importers | valid calls/imports/files artifacts |
| 2 | regression | calls.json items contains `null` + `"str"` rows | resolve succeeds, bad rows skipped, no TypeError | seeded artifact with corrupt rows |
| 3 | regression | changed-hint `node_modules/pkg/index.js` | no upsert record; files.json unchanged for that path | refresh with hinted excluded path present on disk |
| 4 | edge (boundary) | changed-hint `.cache/x.ts` + legit `src/y.ts` together | only `src/y.ts` upserted; excluded hint is a no-op (not a null/fallback trigger) | mixed hint list |
| 5 | edge (files artifact) | files.json items `{"items":"corrupted"}` non-array | indexedFileSet = empty Set analog (coerce to []), no throw | corrupt files.json |

## Test Files

- `tests/index/impactContext.test.js` — cases 1, 2, 5 (file exists).
- `tests/index/indexIncrementalRefresh.test.js` — cases 3, 4 (file exists).
- `tests/index/indexCoreParity.test.js` — rerun; adjust only if it pinned the pre-fix behavior (file exists).

## Verification Commands

```bash
yarn vitest run tests/index/impactContext.test.js tests/index/indexIncrementalRefresh.test.js tests/index/indexCoreParity.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Null/non-object artifact rows never reach `.filePath` derefs.
- [ ] Excluded-dir hints cannot create index rows (src + both mirrors).
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `EXCLUDED_DIR_NAMES` (already defined in both files ~:108/:93); artifact shape `{items: Array}`.
- Produces: `resolveImpactContext({rootDir, changedFiles, changedSymbols, limits})` signature/return unchanged; `resolveChangedHintUpdates` return shape unchanged (excluded paths simply absent from upserts/removals).

---

## Discussion

(chưa có comment)

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (Exec005-2)
SUMMARY: Routed calls/imports/files artifact item lists through a `safeItems` object-row filter in `resolveImpactContext` (src + mirror), and added an `EXCLUDED_DIR_NAMES` segment skip in `resolveChangedHintUpdates` so hinted paths under excluded directories are no-ops instead of index upserts/removals.
TEST_PLAN_FOLLOWED: task §Test Cases — cases 1–5 covered (case 1 via existing happy-path tests; 2+5 new tests in impactContext.test.js; 3+4 new tests in indexIncrementalRefresh.test.js)
FILES_CHANGED:
  - src/index/impactContext.js: added `safeItems` helper (same contract as queryIndex.js); `callItems`/`importItems`/`indexedFileSet` now consume object rows only
  - src/index/buildIndex.js: `resolveChangedHintUpdates` skips hints whose path contains an `EXCLUDED_DIR_NAMES` segment (predicate identical to `collectGitTrackedFiles`)
  - template_project/.claude/ukit/index/lib/index-core.mjs: identical edits at the bundled mirror (`safeItems` already existed there — reused)
  - tests/index/impactContext.test.js: +2 regression tests (poisoned calls.json rows, non-array files.json items)
  - tests/index/indexIncrementalRefresh.test.js: +2 tests (node_modules hint no-op; mixed .cache+legit hint still incremental)
TESTS_ADDED:
  - tests/index/impactContext.test.js: 'skips poisoned item rows in calls.json instead of throwing', 'treats a non-array files.json items as empty instead of throwing'
  - tests/index/indexIncrementalRefresh.test.js: 'does not index a hinted file under node_modules', 'still upserts the legitimate file when hints mix excluded and valid paths'
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/impactContext.test.js tests/index/indexIncrementalRefresh.test.js tests/index/indexCoreParity.test.js (inside .worktrees/task-005)
  result: 43 pass / 0 fail
  output_excerpt: |
    ✓ tests/index/impactContext.test.js (6 tests) 130ms
    ✓ tests/index/indexIncrementalRefresh.test.js (15 tests) 656ms
    ✓ tests/index/indexCoreParity.test.js (22 tests) 875ms
    Test Files  3 passed (3)
    Tests  43 passed (43)
  regression: queryIndexRobustness + relatedTestsRobustness + indexing + indexDiscoveryLiveness → 109 pass / 0 fail
  red_evidence: pre-fix run — 4 new tests failed: TypeError on null row (item.filePath), TypeError "corrupted".map, parsedFiles contained 'node_modules/pkg/index.js', parsedFiles contained '.cache/hinted.ts'
ISSUES: `.claude/ukit/index/lib/index-core.mjs` is gitignored and absent from the worktree; synced the edited template twin into worktree `.claude/` and the main-repo `.claude/` copy — all three byte-identical (verified via cmp)
HANDOFF_TO_REVIEWER: yes — per handoff-fullstack Quality Gate
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/impactContext.test.js tests/index/indexIncrementalRefresh.test.js tests/index/indexCoreParity.test.js
  result: 43 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — cases 2,5 (poisoned rows, non-array items) in impactContext.test.js; cases 3,4 (node_modules hint, mixed .cache+legit) in indexIncrementalRefresh.test.js; ≥2 edge cases present; RED_OUTPUT evidence concrete (TypeError on null row, phantom parsedFiles paths)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - none
NEXT_STATUS_FOR_INDEX: approved
NOTES: safeItems in src/index/impactContext.js:41 mirrors queryIndex.js contract; excluded-dir skip at buildIndex.js:704 uses identical predicate to collectGitTrackedFiles:2139 — excluded hints are no-ops, unsafe paths still return null (full rebuild). Mirror twins byte-identical (cmp-verified); mirror reuses existing safeItems, no duplicate helper. Single-model host override per PLAN.md — executor==reviewer accepted.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
