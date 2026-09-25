# TASK-001 — Migration mapping separation (M04-01)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001..FR-003; §7; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extract the v1→v2 record mapping out of `migrate.js` into a pure,
deterministic `migrateMapping.js` and extend `runMigration` with a full
dry-run plan. Mapping gets explicit rules: stable ids, tombstone
precedence, alias-collision → conflict, candidate isolation,
`legacy-unverified` backfill; unreadable legacy sources never count as
empty.

## Target Files

- `src/core/memory/migrateMapping.js` (new) — pure
  `mapLegacySources(sources, { projectId, now }) → { records, plan[],
  skipped }`. `sources` is the `collectLegacySources` result shape
  (`{user, projects[], sessions[], corruptFiles}`). Record ids:
  `v1-<sha1(sourceKind:type:normalizedText)>`. Plan entries:
  `{id, source, action:'add'|'skip'|'conflict'|'tombstoned', reason}`.
  No I/O; `now` injected.
- `src/core/memory/migrate.js` — consume `mapLegacySources` in
  `buildRecords`; `runMigration(projectRoot,{dryRun})` returns
  `{migrated, skipped, plan, markerPath, backupDir}`; dry-run emits the
  full plan and writes nothing. Keep marker + backup-first contract and
  the `mutateMemory` op `restore` merge (tombstone precedence + fingerprint
  dedupe already live there).
- `tests/core/migrationMapping.test.js` (new) — cases 1–7.
- `tests/core/migrateLegacy.test.js` — extend: dry-run plan shape,
  N× idempotency, unreadable≠empty (cases 8–10).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | mapLegacySources on user+project+session sources | records + plan entries; ids `v1-<sha1>` stable | synthetic sources object |
| 2 | edge (determinism) | same sources mapped twice with fixed `now` | identical records + plan (deep equal) | same input |
| 3 | edge (tombstone) | source whose fingerprint/id is tombstoned | plan action `tombstoned`; record excluded from add set | sources + tombstone list |
| 4 | edge (collision) | legacy project file id resolves to different project identity | plan action `conflict`; not silently rebound | project source w/ mismatched id |
| 5 | edge (candidate) | legacy pending candidate item | `trust_tier:'candidate'` / `meta.legacyStatus:'pending'`; never `active` | candidate-shaped source |
| 6 | edge (unverified) | record lacking provenance | `trust_tier:'legacy-unverified'` backfilled | minimal source |
| 7 | edge (corrupt) | `corruptFiles > 0` | counted in `skipped`; plan notes skip | sources with corruptFiles=2 |
| 8 | integration | `runMigration({dryRun:true})` | returns full `plan`; zero writes (file-hash snapshot of memory dir) | legacy-v1 fixture repo |
| 9 | edge (idempotent) | `runMigration` ×3 on same fixture | identical `records.json`; no duplicates; marker written once | legacy-v1 fixture repo |
| 10 | edge (unreadable) | corrupt legacy json present | `skipped` counts it; `needsMigration` stays true; not treated as empty | fixture + corrupt file |

## Test Files

- `tests/core/migrationMapping.test.js` (new) — cases 1–7.
- `tests/core/migrateLegacy.test.js` — cases 8–10.

## Verification Commands

```bash
yarn vitest run tests/core/migrationMapping.test.js tests/core/migrateLegacy.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: tests-map.json maps `src/core/memory/migrate.js` →
`tests/core/migrateLegacy.test.js`; new module gets a new test file
(≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] `mapLegacySources` is pure (no fs/import side effects) and
      deterministic; ids stable across runs and legacy file renames.
- [ ] `runMigration` dry-run returns full plan and writes nothing;
      N× real runs produce identical store (SPEC FR-002).
- [ ] Tombstone precedence, alias collision→conflict, candidate
      isolation, legacy-unverified backfill all explicit in plan
      (SPEC FR-003).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1.

## Interfaces

- Consumes: `collectLegacySources` source shape (internal, migrate.js);
  `createRecord`/`normalizeRecord` from `records.js`; `mutateMemory`
  `{kind:'project',projectRoot}` op `restore` (existing).
- Produces: `mapLegacySources(sources,{projectId,now}) → {records,plan,
  skipped}` (SPEC §8) — consumed by `migrate.js`; `runMigration` result
  gains `plan` — consumed by TASK-006 CLI (`v2 migrate --dry-run`).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Mapping stays in the same `sources` shape `collectLegacySources` already
builds — no reader changes. Deterministic ids (`v1-<sha1>`) replace any
random id assignment so re-migration dedupes by id AND by the existing
`source_fingerprint` check inside `mutateMemory` restore — belt and
suspenders for the N×-no-duplicates invariant. Tombstone check happens
twice by design: in mapping (plan visibility) and in `mutateMemory`
restore (enforcement).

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (EthnicSkink)
- RED_OUTPUT: `FAIL tests/core/migrationMapping.test.js` (module absent) + `migrateLegacy.test.js case 8/10: Cannot read properties of undefined (reading 'filter')` — result.plan undefined before implementation.
- STATUS: DONE — all 10 cases pass; 139 related memory tests green; `git diff --check` clean.

### What changed

- `src/core/memory/migrateMapping.js` (new): pure `mapLegacySources(sources,
  {projectId, now, episodeTtlMs, tombstones, resolveProjectId})` →
  `{records, plan[], skipped}`. Deterministic ids `v1-<sha1(sourceKind:type:
  normalizedText)>`; plan entries `{id, source(file), action, reason}`.
  Rules: tombstone→`tombstoned` (id OR fingerprint match), resolved-id
  mismatch→`conflict` (file skipped, never rebound), pending candidate→
  `trust_tier:'candidate'` + `status:'stale'` + `meta.legacyStatus:'pending'`,
  default `trust_tier:'legacy-unverified'`, corrupt files→`skip` + counted.
- `src/core/memory/migrate.js`: `collectLegacySources` now attaches file
  names (`userFile`, `projects[].file`, `sessions[]={file,session}`,
  `corrupt[]`); `runMigration` reads prior tombstones via `readRecordStore`,
  pre-resolves legacy project ids (async registry lookup → sync closure),
  returns `{migrated, skipped, plan, markerPath, backupDir}`; dry-run writes
  nothing.
- `src/core/memory/records.js`: `RECORD_ID_RE` accepts `v1-<40hex>` alongside
  `mem_<12hex>` (validate/normalize/supersedes); `createRecord` accepts
  optional `id`.
- `src/core/memory/projectIdentity.js`: new read-only
  `lookupRegisteredProjectId(legacyId)` → projectId | 'ambiguous' | null.
- `src/core/memory/mutateMemory.js`: restore with zero additions skips the
  write — re-runs leave records.json byte-identical (no generation bump).
- Tests: `tests/core/migrationMapping.test.js` (cases 1–7, new);
  `tests/core/migrateLegacy.test.js` (cases 8–10 appended).

### Verification

- `vitest run tests/core/migrationMapping.test.js tests/core/migrateLegacy.test.js` → 24 pass.
- Regression: memoryMigration, memoryRecordsSchema, mutateMemory,
  recordStoreDurability, memoryV2, userMemory, memoryLifecycle,
  memoryLoaderStates, memoryRetrieval, memoryWritersGuard, memoryPolicy,
  projectIdentity, memoryScopeBinding → all pass.
- `git diff --check` → clean. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md, OVERRIDE_APPROVED_BY: human) recorded and applied.
- VERIFICATION_RERUN: `vitest run tests/core/migrationMapping.test.js tests/core/migrateLegacy.test.js` → 24/24 pass; `git diff --check` → clean.
- FINDINGS: `mapLegacySources` is pure/deterministic (`v1-<sha1>` ids, injected `now`, no I/O); tombstone precedence enforced in mapper (plan visibility) and again in `mutateMemory` restore (enforcement); alias collision → `conflict` with file skipped, never rebound; pending candidates → `trust_tier:'candidate'` + `status:'stale'` (never active); `legacy-unverified` backfill is the default; corrupt files counted in `skipped` + plan `skip` entries, never treated as empty. `runMigration` dry-run returns full `plan` before any backup/write; no-op restore early-returns without `records` so `mutateRecordStore` skips the write (byte-identical re-runs, no generation bump); `onCorrupt:'quarantine-empty'` correctly scoped to `op==='restore'` only. `RECORD_ID_RE` extension is consistent across validate/normalize/supersedes. `lookupRegisteredProjectId` is read-only, fail-closed on corrupt registry. No blocking findings.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
