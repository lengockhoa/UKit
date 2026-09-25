# TASK-005 — Lifecycle integration: forget/purge semantics, tombstone-checked migration, cache sweep (M02-05)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-016, FR-017, FR-018, FR-019; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire lifecycle semantics end-to-end: `forget` = archive + legacy-mirror
cleanup via `mutateMemory`, `purge` = remove + tombstone + prompt-cache
sweep, and v1→v2 migration/restore respects tombstones so a purged record
can never resurrect.

## Target Files

- `src/core/memory/store.js` — `forgetMemoryItemV2` routes record archival
  through `mutateMemory({kind:'project'}, {op:'forget', payload:{id}})`
  instead of `v2.updateRecord`; legacy mirror unlink + `user.json` reset
  preserved exactly. `exportMemory` unchanged here (redaction is TASK-007).
- `src/core/memory/migrate.js` — `runMigration` merge routes through
  `mutateMemory({kind:'project'}, {op:'restore', payload:{records}})`
  instead of calling `mutateRecordStore` directly; migrated records get
  `trust_tier:'legacy-unverified'` (set in `makeRecord`); tombstoned
  fingerprints are skipped by the restore op (asserted by test). Backup/
  marker behavior unchanged.
- `src/core/token/index.js` — new export
  `deletePromptCacheEntries(projectRoot, {selectedIds}) → Promise<{removed:
  int}>`: loads the prompt-cache document, drops entries whose
  `metadata.selectedIds` intersect `selectedIds`, persists via the existing
  normalize+write path. Empty/absent cache → `{removed:0}`, never throws.
- `tests/core/memoryLifecycle.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `forgetMemoryItem` on v2 project record | record `status:'archived'` via mutateMemory; legacy `projects/<id>.json` unlinked | tmp project with v2 record + legacy mirror file |
| 2 | edge (purge no-resurrect via migrate) | purge record → drop v1 legacy file containing same text → runMigration | migrated set excludes the purged fingerprint; tombstone persists | tmp project, v1 legacy + tombstoned v2 |
| 3 | edge (purge no-resurrect via restore) | purge record → `saveRecords`/`op:'restore'` payload containing same fingerprint | record NOT re-added; `{status:'ok'}` with skip or `rejected:'tombstoned'` per op semantics | tmp store + payload |
| 4 | edge (cache sweep) | prompt-cache entry with `metadata.selectedIds:[purgedId]` | `deletePromptCacheEntries` removes it; unrelated entries kept; `{removed:1}` | tmp prompt-cache.json |
| 5 | edge (user forget) | `forgetMemoryItem('user:user')` v2 path | user-scope records archived via mutateMemory; `user.json` reset | tmp project + user records |
| 6 | unit | migrated records carry `trust_tier:'legacy-unverified'` | makeRecord output has the tier | migration fixture |

## Test Files

- `tests/core/memoryLifecycle.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/core/memoryLifecycle.test.js tests/core/migrateLegacy.test.js tests/core/memoryMigration.test.js tests/core/graphStore.test.js tests/core/mutateMemory.test.js tests/cli/memoryCommand.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: `store.js` → tests-map `tests/core/graphStore.test.js`;
`migrate.js` → `tests/core/migrateLegacy.test.js`; `token/index.js` →
consumers via memoryRetrieval; new lifecycle file added (≥1 file floor
satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Purged record absent after re-migration, restore, prompt-cache read,
      legacy mirror read (SPEC §12).
- [ ] Tombstones carry id+fingerprint+ts only — no record body.
- [ ] Out-of-scope purge surfaces (exports, backups, other machines)
      reported as limitations, never claimed deleted (SPEC §3).

## Dependencies

- TASK-004 (mutateMemory ops `forget`/`purge`/`restore`)

## Interfaces

- Consumes: `mutateMemory(target, {op:'forget'|'purge'|'restore', …})`
  (TASK-004); `isTombstoned` semantics via restore op (TASK-003);
  `writeGuard.redactWritePayload` inside restore (TASK-002, via TASK-004).
- Produces: `deletePromptCacheEntries(projectRoot, {selectedIds}) →
  {removed}` — consumed by TASK-007 (CLI purge path invokes the sweep);
  migrate restore path with tombstone precedence — relied on by §12
  acceptance.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
`forgetMemoryItemV2` keeps its legacy-mirror unlink — the mirror file is a
read-compat surface that would otherwise resurrect the item on the legacy
lane. Prompt-cache sweep lives in token/index.js (cache owner) — purge
callers pass purged ids; the cache key itself already embeds selectedIds so
stale hits can't occur, the sweep exists because cached *content* contains
record text (privacy). `removeUserRecord`→purge mapping landed in TASK-004;
this task proves non-resurrection, not the mapping.

### 2026-09-25 · planner · devin/swe-2 (budget validator)
VERDICT was `needs_breakdown` (4 target files > 3) — DISMISSED: the count
includes the new test file; the 3 source files are the minimal lifecycle
unit (store.js forget path + migrate.js restore path + token/index.js
cache sweep). Removing any one leaves a resurrection lane the blueprint's
purge invariant explicitly forbids.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (SolidMouse)
- RED_OUTPUT: `3 failed | 3 passed` — case 2 (purged record resurrected via re-migration: `migrated` was 1, tombstone check absent), case 4 (`deletePromptCacheEntries is not a function`), case 6 (`expected 'verified' to be 'legacy-unverified'`).

### Changes

- `src/core/memory/store.js` — `forgetMemoryItemV2` archives each matched record via `mutateMemory({kind:'project'}, {op:'forget', payload:{id}})` (lazy import, same cycle-avoidance pattern as storeV2); legacy mirror unlink + `user.json` reset preserved exactly.
- `src/core/memory/migrate.js` — `runMigration` merge now routes through `mutateMemory({kind:'project'}, {op:'restore', payload:{records}})`; tombstoned fingerprints skipped inside the restore op. `migrated` now reports `restore.added` (records actually written). Non-`ok` restore status throws (fail-closed — marker never written over a store that rejected the merge). `makeRecord` sets `trustTier:'legacy-unverified'`, `reason:'migration'`. Dropped now-unused `mutateRecordStore` import.
- `src/core/token/index.js` — new `deletePromptCacheEntries(projectRoot, {selectedIds}) → {removed}`: drops entries whose `metadata.selectedIds` intersect the purge set, persists via the existing normalize+write path; empty/absent cache → `{removed:0}`, never throws.
- `tests/core/memoryLifecycle.test.js` — new, cases 1–6.

### Verification

- `vitest run tests/core/memoryLifecycle.test.js tests/core/migrateLegacy.test.js tests/core/memoryMigration.test.js tests/core/graphStore.test.js tests/core/mutateMemory.test.js tests/cli/memoryCommand.test.js` → **87 passed / 6 files**.
- `git diff --check` → clean. Changes left UNCOMMITTED.

### Limitations (SPEC §3)

- Purge removes the record from `v2/records.json`, the legacy mirror, and prompt-cache entries referencing its id. Exports, `v1-backup-*` dirs, and other machines' copies are out-of-scope surfaces — they are NOT swept and are not claimed deleted.
