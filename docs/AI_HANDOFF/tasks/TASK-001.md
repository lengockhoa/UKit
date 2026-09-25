# TASK-001 — memory: no-op restore wipes v2 store + promote drops valid_until (C79-01/18, ST-003)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-018, ST-001, ST-003
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Stop a fully-deduped `restore` from wiping the entire v2 store (the no-op branch returns a top-level `records: []` that forces a `writeRecordStore` of an empty array — bypassing tombstones, unrecoverable), and stop `ukit memory v2 promote` leaving an episode's `valid_until` on a promoted project_rule (silent expiry ~90d later). Repin stale D8 audit expectation to the post-fix no-op contract.

## Target Files

- `src/core/memory/mutateMemory.js:296-298` — no-op restore branch returns `{ result }` WITHOUT `records` key so `mutateRecordStore` skips the write (its own comment already says skip-write).
- `src/cli/commands/memory.js:188-200` — promote patch adds `valid_until: null`.

Repinned test files are listed under `## Test Files` (they are targets of the repin, not source edits): `tests/audit/memory.test.js` (ST-003) and `tests/core/memoryLoaderStates.test.js` (ST-001).

## Progress

(planner note: first milestone entry expected at RED confirmation.)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | restore with new unique records | `{status:'ok', added:N}`, records persisted | tmp store + incoming records |
| 2 | regression | fully-deduped restore re-run | records.json byte-identical, generation unbumped, all existing records still present | v2 store with 3 records; restore same 3 |
| 3 | edge (boundary) | restore where SOME dedupe, some new | only new records appended; existing bytes for unchanged region unaffected | 2 dup + 1 new incoming |
| 4 | regression | promote episode with valid_until → project_rule | promoted record has `valid_until: null`, type `project_rule` | episode record with valid_until = now+90d |
| 5 | edge (stale repin) | D8 marker-less re-run on fully merged corpus | `migrated >= 0` AND sentinel + legacy records survive | audit/memory D8 fixture |

## Test Files

- `tests/core/mutateMemory.test.js` — cases 1-3 (file exists).
- `tests/cli/memoryCommand.test.js` — case 4 (file exists).
- `tests/audit/memory.test.js` — case 5 repin (D8 describe block, file exists).
- `tests/core/memoryLoaderStates.test.js` — ST-001 `toMatchObject` + generation repin (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/mutateMemory.test.js tests/cli/memoryCommand.test.js tests/audit/memory.test.js tests/core/memoryLoaderStates.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Fully-deduped restore leaves the store byte-identical (no generation bump, zero record loss).
- [ ] Promoted project_rule carries `valid_until: null`.
- [ ] D8 + loader-states stale tests repinned and green.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `mutateMemory` restore no-op returns `{result}` only — `mutateRecordStore`'s `mutation.records !== undefined` contract preserved; promote patch now sets `valid_until` (already in `PATCHABLE_FIELDS`).

---

## Discussion

(chưa có comment)
