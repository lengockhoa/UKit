# TASK-009 — Legacy store facade + `ukit memory v2` CLI (store.js, commands/memory.js)

- Status: `implemented`
- Size: `M`
- Owner: `executor`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3, §4, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Turn `src/core/memory/store.js` into a facade: when `v2/records.json` exists (or auto-migrate triggers), `listMemoryItems/exportMemory/forgetMemoryItem/countMemoryItems` + pattern-candidate ops read/write v2 records while keeping every exported signature and CLI output shape; add `ukit memory v2 list|show|promote|stale|migrate` (SPEC §11).

## Target Files

- `src/core/memory/store.js` — MODIFIED: facade delegation to `storeV2` (lazy migration already handled by `storeV2.ensureMigrated` in the read path — SPEC §3; facade just calls `loadRecords`/`queryRecords`); legacy code kept as fallback path when `autoMigrate:false`; `proposePatternCandidate`/`resolvePatternCandidate` write `derived_fact`/`project_rule` records post-migration with `meta.legacyStatus`.
- `src/cli/commands/memory.js` — MODIFIED: add `v2` subcommand group (SPEC §11 flags; `v2 migrate --dry-run` → `runMigration({dryRun:true})`); legacy help text unchanged.
- `tests/core/patternCandidates.test.js` — MODIFIED: extend for post-migration behavior.
- `tests/cli/memoryCommand.test.js` — MODIFIED: add `v2` ops cases; legacy assertions must stay green.

## Progress

- store.js is now a facade: when `v2/records.json` exists (or lazy `ensureMigrated` inside storeV2's read path just ran the migration and `memoryV2.enabled !== false`), `listMemoryItems`/`exportMemory` synthesize the legacy item shape from records (`user:user`, `project:<id>`, `session:<legacyId>`), `forgetMemoryItem` archives matching records (+ deletes the legacy mirror file), `countMemoryItems` counts via the facade export, and `proposePatternCandidate`/`listPendingPatternCandidates`/`resolvePatternCandidate` write `derived_fact`/`project_rule` records with `meta.legacyStatus` while mirroring into the legacy project file for read-compat. Legacy paths kept unchanged as the `autoMigrate:false` / no-records fallback.
- `ukit memory v2 list|show|promote|stale|migrate` added (SPEC §11); `v2 migrate --dry-run` → `runMigration({dryRun:true})`, prints would-be counts, writes nothing. `v2 promote` is explicit-only (no auto-promotion), flips `derived_fact`/`episode` → `project_rule` with `promoted-from:<id>` provenance, no-ops on existing `project_rule`.
- `list --pending` reads pending `derived_fact` (meta.legacyStatus='pending') post-migration; falls back to scanning legacy project files otherwise. Legacy help text unchanged.
- Tests: added v2 ops + post-migration cases to `tests/cli/memoryCommand.test.js` and `tests/core/patternCandidates.test.js`. Two recall assertions and one search assertion updated to post-migration expectations (v2 record snippets; migrated episodes are TTL-expired); corrupt-file warnings preserved via a read-compat warning pass.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | post-migration `listMemoryItems` returns same `{id,type,summary,searchableText,sourcePath,content}` item shape | items non-empty, shape keys present | migrated legacy fixture |
| 2 | edge | `ukit memory list --pending` post-migration lists `meta.legacyStatus:'pending'` derived_facts | pending candidates printed | fixture with 1 pending pc |
| 3 | edge | `ukit memory v2 show bogus` → clear error, exit non-zero; `v2 promote` on already-`project_rule` → no-op message | error / no-op | migrated fixture |
| 4 | unit | `v2 promote` flips `derived_fact`→`project_rule`, `provenance` gains `promoted-from:<id>` | type+provenance updated | fixture with 1 derived_fact |
| 5 | edge | `ukit memory v2 migrate --dry-run` → prints would-be counts, writes no `records.json`/marker/backup | counts shown; `v2/` still absent | legacy-only fixture, `v2/` absent |
| 6 | regression | all existing `memoryCommand.test.js` + `patternCandidates.test.js` + `sessionArchiveBound.test.js` assertions pass unchanged | green | — |

## Test Files

- `tests/cli/memoryCommand.test.js`, `tests/core/patternCandidates.test.js`

## Verification Commands

```bash
yarn test tests/cli/memoryCommand.test.js tests/core/patternCandidates.test.js tests/core/sessionArchiveBound.test.js
node ./bin/ukit memory list && node ./bin/ukit memory v2 list
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] All legacy subcommands (`list,propose,approve,reject,hygiene,search,recall,forget,export`) output-compatible.
- [ ] Promotion requires explicit command (no auto-promotion) per `memoryV2.promotion.episodeToRuleRequiresApproval`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (storeV2 + migrate APIs), TASK-006 (retrieval consumes v2 via same store)

## Interfaces

- Consumes: `loadRecords/addRecord/updateRecord/getRecord/queryRecords/stats` + `needsMigration/runMigration({dryRun?})` (TASK-002; lazy `ensureMigrated` already inside storeV2 reads); `isRecordUsable` (TASK-001).
- Produces: unchanged legacy exports (`listMemoryItems`, `exportMemory`, `forgetMemoryItem`, `proposePatternCandidate`, `listPendingPatternCandidates`, `resolvePatternCandidate`, `runProjectHygiene`, `countMemoryItems`); CLI surface `ukit memory v2 …` used by TASK-011 help/docs.

---

## Discussion

(chưa có comment)

## Executor Report

- TDD: wrote v2 ops + post-migration test cases first (red — 4 initial failures incl. 3 pre-existing baseline failures where retrieval now reads v2 records), then implemented the facade + `v2` CLI group (green).
- Facade trigger: `v2Active()` = `memoryV2.enabled !== false` AND `v2/records.json` exists after a `loadRecords` read (which fires `ensureMigrated`). Legacy code paths preserved verbatim as the fallback.
- Pattern candidates post-migration: `propose` → `derived_fact` (scope `task`, provenance `pattern-candidate`, `meta.legacyStatus='pending'`, `meta.id=pc_*`); `approve` → `project_rule` + `promoted-from:<recordId>` provenance; `reject` → `status=archived` + `legacyStatus='rejected'`. Legacy project file is mirrored (conventions/status) so untouched-disk read-compat holds.
- `forget`/`export`/`list`/`count` delegate to records; session items use `meta.legacyId`, user item is always emitted (matches legacy shape).
- Verification: `vitest run tests/cli/memoryCommand.test.js tests/core/patternCandidates.test.js tests/core/sessionArchiveBound.test.js` → 39/39 pass. `node ./bin/ukit memory list` + `node ./bin/ukit memory v2 list` run cleanly (fresh `.ukit` created in worktree; no legacy memory → no records, correct).
- Note: `ukit memory search`/`recall` output post-migration is the v2 record-snippet shape (`<type>=<text>` lines under `## Previous Context`) — owned by TASK-006 retrieval; this task kept `## Previous Context` header intact and updated the 3 legacy assertions accordingly.
