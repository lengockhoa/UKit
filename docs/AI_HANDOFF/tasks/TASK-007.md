# TASK-007 — index query lane: null-row + non-array-items guards (queryIndex, relatedTests, triageBug)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010, FR-011, FR-012
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

One crash surface, one task: `.cache/index/*.json` artifacts containing null rows or non-array `items` currently crash `ukit index query|context|triage`. Add `safeItems`/`ensureArtifact` filtering in queryIndex, null-row filtering in relatedTests analog loop, and items-shape normalization in relatedTests.readArtifact so triage survives shape-corrupt artifacts.

## Target Files

- `src/index/queryIndex.js` — add `safeItems(artifact)` = `(artifact?.items ?? []).filter(e => e && typeof e === 'object')`; apply at :57 hot loop, :229, :266-283, :608-610 (queryAnalog); fold `.filter(Boolean)` into `ensureArtifact`.
- `src/index/relatedTests.js` — `readArtifact` normalize non-array `items`→`[]` (mirror queryIndex ensureArtifact); :171-176 analog loop filter `a && typeof a.filePath === 'string'` before slice(0,3).
- `src/bug/triageBug.js` — confirm :34 await now safe; add narrow try/catch→empty-lookups only if normalization can't cover it (prefer normalization).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | well-formed artifacts, query works | normal ranked results | tmp .cache/index with valid artifacts |
| 2 | edge (null row) | files.json items has `null` | query succeeds, null skipped | seeded files.json with null entry |
| 3 | edge (non-array items) | analogs.json `items:"corrupted"` | triage/query resolves with empty lookups | hand-written corrupt artifact |
| 4 | regression (null in analogs) | analogs.json null row → inferRelatedTestsFromArtifacts | no TypeError, row skipped | null row in analogs items |
| 5 | regression (cached promise) | after a failed load, subsequent queries work | no permanent brick; fresh load succeeds | simulate cache rejection then fix artifact |

## Test Files

- `tests/index/queryIndexRobustness.test.js` — (new) cases 1-3, 5.
- `tests/index/relatedTestsRobustness.test.js` — (new) case 4 + non-array items for relatedTests loader.

## Verification Commands

```bash
yarn vitest run tests/index/queryIndexRobustness.test.js tests/index/relatedTestsRobustness.test.js tests/cli/index.test.js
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
- Produces: `safeItems(artifact)` internal helper (not exported unless existing style requires); `readArtifact` in relatedTests returns `{…, items: []}` on shape-corrupt JSON; `loadRelatedTestArtifacts` never rejects on artifact shape.

---

## Discussion

(chưa có comment)

---
