# TASK-005 — recordStore extraction + userMemory store

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 5)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extract the v2 record-document read/write core out of `storeV2.js` into a reusable
`recordStore.js`, then build `userMemory.js` — the canonical user-scope memory API at
`~/.ukit/storage/memory/v2/records.json` — plus `loadMergedRecords` (project ++ user,
user wins id collision).

## Target Files

- `src/core/memory/recordStore.js` — (new) `readRecordStore(recordsPath)` →
  `{records, invalidSkipped}` (tolerant: missing → `{records:[]}`, unparseable →
  `{records:[], invalidSkipped:1}`, per-record `normalizeRecord` skip) and
  `writeRecordStore(recordsPath, records)` → normalize + atomic
  `{schemaVersion: 2, records}` write via `fileOps.writeJson`. Logic moved verbatim
  from `storeV2.js` `readStore`/`saveRecords`.
- `src/core/memory/storeV2.js` — delegate `readStore`/`saveRecords` internals to
  `recordStore.js`; keep every public signature `(projectRoot, …)` and the lazy
  `ensureMigrated` flow unchanged.
- `src/core/memory/userMemory.js` — (new) `loadUserRecords`, `saveUserRecords`,
  `addUserRecord`, `updateUserRecord`, `getUserRecord`, `queryUserRecords`,
  `userMemoryStats` (all take `{homeDir}={}` and resolve via `buildUserPaths`), and
  `loadMergedRecords(projectRoot, {homeDir}={})` → `loadRecords(projectRoot)` ++
  `loadUserRecords` with user record winning on id collision. No v1→v2 migration.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | user CRUD round-trip | `addUserRecord({type:'procedure',scope:'user',text:'always rebase'})` → `loadUserRecords` returns it; `getUserRecord(id)` matches; `updateUserRecord(id,{status:'archived'})` persists | tmp homeDir |
| 2 | edge (missing data) | absent records.json | `loadUserRecords` on empty home → `[]`, no throw; `userMemoryStats` → `total:0` | tmp homeDir, no files |
| 3 | edge (precedence/collision) | merged user wins id | same `id` record in project + user stores → `loadMergedRecords` returns the user copy once | tmp project + tmp home |
| 4 | regression | storeV2 API unchanged | existing `tests/core/memoryV2.test.js` + `memoryMigration.test.js` stay green against the delegated implementation | repo suite |

## Test Files

- `tests/core/userMemory.test.js` — (new).
- `tests/core/memoryV2.test.js`, `tests/core/memoryMigration.test.js` — regression only.

## Verification Commands

```bash
yarn test tests/core/userMemory.test.js tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `storeV2.js` public API and lazy migration unchanged.
- [ ] User store writes atomically via `writeJson` (tmp+rename).
- [ ] No regression in memory suites.

## Dependencies

- TASK-001 (`buildUserPaths`)

## Interfaces

- Consumes: `buildUserPaths({homeDir?}={})` (TASK-001); `createRecord`,
  `normalizeRecord` from `records.js`; `readJsonIfExists`, `writeJson` from
  `fileOps.js`; `loadRecords` from `storeV2.js`.
- Produces: `readRecordStore(recordsPath)`, `writeRecordStore(recordsPath, records)`;
  user-memory API `loadUserRecords/saveUserRecords/addUserRecord/updateUserRecord/
  getUserRecord/queryUserRecords/userMemoryStats (…,{homeDir}={})`;
  `loadMergedRecords(projectRoot,{homeDir}={}) → record[]` — consumed by TASK-008.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
`ensureMigrated` stays in `storeV2.js` — the user store has no v1 legacy, so
`userMemory.js` must NOT trigger migration. `PATCHABLE_FIELDS` list moves with the
update logic or is imported by userMemory — keep one copy (export from recordStore or
records.js, executor's choice; do not duplicate the constant).

---
