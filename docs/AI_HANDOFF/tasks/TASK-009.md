# TASK-009 — Legacy store facade + `ukit memory v2` CLI (store.js, commands/memory.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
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

(none yet)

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
