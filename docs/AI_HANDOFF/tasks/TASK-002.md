# TASK-002 — Memory v2 store + migration (storeV2.js, migrate.js, runtimePaths)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3, §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Persist v2 records in `.ukit/storage/memory/v2/records.json` (atomic JSON store, SPEC §3) and ship the old→new migration per the SPEC §4 mapping table — idempotent, backup-first, legacy files untouched.

## Target Files

- `src/core/memory/storeV2.js` — NEW: `loadRecords/saveRecords/addRecord/updateRecord/getRecord/queryRecords/stats` per SPEC §3. Read ops (`loadRecords`/`queryRecords`/`stats`) call internal `ensureMigrated(projectRoot)` first — when `memoryV2.autoMigrate` on + `v2/records.json` absent + legacy files exist, it runs `runMigration` (lazy-require `migrate.js` to break the import cycle; per-process memoized). This makes every consumer (retrieval, facade, CLI) trigger lazy migration — SPEC §3/§4.
- `src/core/memory/migrate.js` — NEW: `needsMigration/runMigration({dryRun?})` per SPEC §4; backup to `v1-backup-<ts>/`, marker `v2/migrated-from-v1.json`. `dryRun` reports would-be counts without writing records/marker/backup (consumed by TASK-009's `--dry-run` flag).
- `src/core/runtimePaths.js` — MODIFIED: add `memoryV2Dir` (`<memoryRoot>/v2`), `memoryV2RecordsPath` (`<memoryV2Dir>/records.json`).
- `tests/core/memoryV2.test.js` — EXTEND (same file TASK-001 creates; this task runs in a later wave so no same-wave conflict): store CRUD + stats cases.
- `tests/core/memoryMigration.test.js` — NEW: migration cases.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `addRecord`→`loadRecords` round-trip persists all fields | loaded record deep-equals created | tmp projectRoot with `.ukit/storage/memory/` |
| 2 | edge | corrupt `records.json` → `loadRecords` returns `[]`, `stats().invalidSkipped` path doesn't crash | `[]`, no throw | `records.json` containing `not-json` |
| 3 | edge | `updateRecord` on missing id → `null`; on existing → patch applied | `null` / patched record | store with 1 record |
| 4 | unit | `runMigration` maps full legacy corpus per §4 (rules→project_rule user, decisions→derived_fact, session→episode, pending pc→derived_fact task) | counts match; each record has provenance `legacy:*` + `source_fingerprint` | fixture: user.json{rules,preferences}, projects/p1.json{conventions,decisions,patternCandidates}, sessions/s1.json |
| 5 | edge | `runMigration` twice → second is no-op (`migrated:0`), marker exists | `{migrated:0}` + marker file | fixture migrated once |
| 6 | edge | migration with no legacy files → `needsMigration()===false`, `runMigration` no-op | false / `{migrated:0}` | empty memory dir |
| 7 | regression | legacy files remain on disk + `v1-backup-*` created before write | backup dir non-empty; originals intact | same fixture as #4 |
| 8 | unit | `loadRecords`/`queryRecords` on legacy-only fixture (autoMigrate on) auto-runs `runMigration` then returns migrated records | records non-empty + marker exists after single read | legacy user.json present, `v2/` absent |
| 9 | edge | `runMigration({dryRun:true})` → counts reported, no `records.json`/marker/backup written | counts >0; `v2/` dir still absent | same fixture as #4 |

## Test Files

- `tests/core/memoryV2.test.js`, `tests/core/memoryMigration.test.js`

## Verification Commands

```bash
yarn test tests/core/memoryV2.test.js tests/core/memoryMigration.test.js tests/core/runtimeConfig.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Writes atomic via `fileOps.writeJson`; no `fs.writeFileSync` direct to records.json.
- [ ] Migration idempotent + backup-first; legacy files never mutated.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`createRecord`, `validateRecord`, `normalizeRecord`)

## Interfaces

- Consumes: `createRecord/validateRecord/normalizeRecord` (TASK-001); `buildRuntimePaths` (`runtimePaths.js`); `readJsonIfExists/writeJson` (`fileOps.js`); `runHygiene` (`hygiene.js`) for archive caps on session→episode TTL.
- Produces: `loadRecords/saveRecords/addRecord/updateRecord/getRecord/queryRecords/stats` + internal `ensureMigrated` lazy-migration hook in the read path (SPEC §3), `needsMigration/runMigration({dryRun?})` (SPEC §4); `runtimePaths.memoryV2Dir/memoryV2RecordsPath`. Used by TASK-006, TASK-009.

---

## Discussion

(chưa có comment)

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
$ vitest run tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
 FAIL  tests/core/memoryMigration.test.js [ tests/core/memoryMigration.test.js ]
Error: Failed to load url ../../src/core/memory/migrate.js (resolved id: ../../src/core/memory/migrate.js) in tests/core/memoryMigration.test.js. Does the file exist?
 FAIL  tests/core/memoryV2.test.js [ tests/core/memoryV2.test.js ]
Error: Failed to load url ../../src/core/memory/storeV2.js (resolved id: ../../src/core/memory/storeV2.js) in tests/core/memoryV2.test.js. Does the file exist?
 Test Files  2 failed (2)
      Tests  no tests
```
Verification Output:
```
$ vitest run tests/core/memoryV2.test.js tests/core/memoryMigration.test.js tests/core/runtimeConfig.test.js
 ✓ tests/core/memoryV2.test.js (10 tests) 28ms
 ✓ tests/core/runtimeConfig.test.js (17 tests) 34ms
 ✓ tests/core/memoryMigration.test.js (7 tests) 39ms
 Test Files  3 passed (3)
      Tests  34 passed (34)
```
Status: PASS
Note: techStack[] maps to one derived_fact per entry (spec: string/array → per-item records), so fixture total = 13; saveRecords drops unrecoverable entries at write time so read-side invalidSkipped counts only on-disk corruption. Milestone commit on branch handoff/task-002: "milestone: memory v2 store + migration".
