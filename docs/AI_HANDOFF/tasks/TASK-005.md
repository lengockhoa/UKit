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
