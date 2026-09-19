# TASK-006 — Memory v2 retrieval + injection upgrade (retrieval.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2–§4, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Upgrade `src/core/memory/retrieval.js` to rank v2 records (with status/valid_until filtering, provenance-aware weights) while keeping `getContextInjection`'s `## Previous Context` output shape and prompt-cache behavior. Lazy migration needs no hook here — `storeV2`'s read path auto-migrates (SPEC §3 `ensureMigrated`), so first `getContextInjection` triggers it. Legacy path stays as fallback when migration hasn't run (e.g., `autoMigrate:false`).

## Target Files

- `src/core/memory/retrieval.js` — MODIFIED: internal ranking switches to `storeV2.queryRecords` when records exist (`isRecordUsable` filter); `queryRecords` auto-triggers migration via `ensureMigrated` (TASK-002) — no explicit migration call in this file; keeps exported signatures `search`, `expand`, `getContextInjection`. Weight table: `project_rule`×7, `derived_fact`×5, `procedure`×5, `episode`×3; recency bonus on `created_at`; stale/contradicted excluded; `valid_until` enforced via `isRecordUsable`.
- `tests/core/memoryRetrieval.test.js` — MODIFIED: extend with v2 cases (below); existing legacy tests must stay green.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `search` over v2 records ranks matching `project_rule` above `episode` | rule first, score>0 | store with 1 rule + 1 episode sharing a token |
| 2 | edge | `stale`/`archived`/expired records excluded from search + injection | absent from results | records with each non-usable state |
| 3 | edge | empty v2 store + legacy files present, `memoryV2.autoMigrate:false` → legacy path still works (fallback compat) | legacy item in results | legacy user.json only, no records.json, config autoMigrate off |
| 4 | unit | `getContextInjection` output still starts `## Previous Context` and honors `maxTokens` | header + bounded length | migrated fixture, `maxTokens:200` |
| 5 | regression | existing memoryRetrieval tests unchanged pass | green | — |

## Test Files

- `tests/core/memoryRetrieval.test.js`

## Verification Commands

```bash
yarn test tests/core/memoryRetrieval.test.js tests/core/memoryV2.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Exported signatures unchanged; `## Previous Context` + pressure-phase plan + prompt-cache key family preserved.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`isRecordUsable`), TASK-002 (`storeV2.queryRecords` + `ensureMigrated` lazy-migration hook) — same-wave dep: TASK-002 must land first in Wave 1; retrieval builds against its API.

## Interfaces

- Consumes: `queryRecords` (TASK-002 — includes `ensureMigrated` auto-migration side effect), `isRecordUsable` (TASK-001); existing `compactContextBlock`, prompt-cache helpers.
- Produces: unchanged public API (`search`, `expand`, `getContextInjection`) now backed by v2; TASK-009's facade relies on `listMemoryItems` compat behavior defined here.

---

## Discussion

(chưa có comment)

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
 FAIL  tests/core/memoryRetrieval.test.js > memory retrieval v2 records > ranks a matching project_rule above an episode sharing the same token
AssertionError: expected 0 to be greater than 0
 FAIL  tests/core/memoryRetrieval.test.js > memory retrieval v2 records > excludes stale, archived, contradicted and expired records from search and injection
AssertionError: expected [] to include 'mem_1e5b80961149'
 FAIL  tests/core/memoryRetrieval.test.js > memory retrieval v2 records > keeps the ## Previous Context header and honors maxTokens with v2 records
AssertionError: expected false to be true // Object.is equality
 Test Files  1 failed (1)
      Tests  3 failed | 14 passed (17)
```
Verification Output:
```
$ vitest run tests/core/memoryRetrieval.test.js tests/core/memoryV2.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006
 ✓ tests/core/memoryV2.test.js (5 tests) 3ms
 ✓ tests/core/memoryRetrieval.test.js (17 tests) 53ms
 Test Files  2 passed (2)
      Tests  22 passed (22)
```
Status: PASS
Note: storeV2.js not yet in this worktree (TASK-002 parallel). Added `src/core/memory/storeV2Loader.js` (defensive lazy bridge to `storeV2.queryRecords`; returns [] on missing module → legacy fallback). Tests mock the loader against a `records.json` fixture; the real store's `ensureMigrated` auto-migration is untouched (no explicit migration call in retrieval.js). Weight table project_rule×7/derived_fact×5/procedure×5/episode×3 + confidence + created_at recency; stale/contradicted/archived/expired excluded via `isRecordUsable`; `## Previous Context` header, pressure plan, prompt-cache key family preserved.
