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
