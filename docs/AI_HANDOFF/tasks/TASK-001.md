# TASK-001 — Memory v2 record schema (records.js)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create the Memory v2 record module — schema constants, validation, normalization, creation, usability check — that all other memory-v2 tasks build on.

## Target Files

- `src/core/memory/records.js` — NEW: full implementation per SPEC §2.
- `tests/core/memoryV2.test.js` — NEW: tests below (records section).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `createRecord` fills defaults (id `mem_*`, status `active`, created_at, confidence 1.0) | valid record, `validateRecord().ok === true` | `{type:'episode',scope:'session',text:'did X',provenance:'legacy:session',createdBy:'migration'}` |
| 2 | edge | `createRecord` rejects empty text / bad type / confidence >1 | throws or `validateRecord` errors non-empty | `{type:'bogus'}` / `{text:''}` / `{confidence:2}` |
| 3 | edge | `normalizeRecord` on garbage returns null; on partial coerces | `null` for non-object; coerced record missing fields filled | `{}`, `null`, `{type:'episode',text:'x'}` |
| 4 | edge | `isRecordUsable` false for `stale`/`archived` and past `valid_until` | false | record with `status:'stale'`; record with `valid_until: now-1` |

## Test Files

- `tests/core/memoryV2.test.js`

## Verification Commands

```bash
yarn test tests/core/memoryV2.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Enums frozen; exports match SPEC §2 signatures exactly.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `createRecord`, `validateRecord`, `normalizeRecord`, `isRecordUsable`, `RECORD_TYPES`, `RECORD_SCOPES`, `RECORD_STATUSES` — exact signatures in SPEC §2. Used by TASK-002, TASK-006, TASK-009.

---

## Discussion

(chưa có comment)

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-8
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
 FAIL  tests/core/memoryV2.test.js [ tests/core/memoryV2.test.js ]
Error: Failed to load url ../../src/core/memory/records.js (resolved id: ../../src/core/memory/records.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-001/tests/core/memoryV2.test.js. Does the file exist?
 ❯ loadAndTransform node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
 Test Files  1 failed (1)
      Tests  no tests
```

Verification Output:
```
$ yarn test tests/core/memoryV2.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-001
 ✓ tests/core/memoryV2.test.js (5 tests) 3ms
 Test Files  1 passed (1)
      Tests  5 passed (5)
Done in 0.48s.

# Regression (related suite):
$ yarn test tests/core/memoryRetrieval.test.js
 ✓ tests/core/memoryRetrieval.test.js (13 tests) 39ms
 Test Files  1 passed (1)
      Tests  13 passed (13)
Done in 0.54s.
```

Status: PASS
Note: node_modules absent in fresh worktree — ran `yarn install --frozen-lockfile` first. No regressions.
