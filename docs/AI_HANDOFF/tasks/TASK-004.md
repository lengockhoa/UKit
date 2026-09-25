# TASK-004 — Safe backup/restore + corruption diagnostic (M04-J1c)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008, FR-009; §7; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `storeBackup.js`: snapshot the v2 store(s) into a manifest-ed
backup dir, restore through the guarded `mutateMemory` op `restore`
(tombstone precedence — a restore never resurrects a purge), and a
read-only `diagnoseStore` corruption/state diagnostic.

## Target Files

- `src/core/memory/storeBackup.js` (new) —
  `createBackup({projectRoot, homeDir?, outDir, includeUser?}) →
  {backupDir, manifest}`; `restoreBackup(backupDir, {projectRoot,
  homeDir?, dryRun?}) → {restored, skipped, plan[]}`;
  `diagnoseStore({projectRoot, homeDir?}) → {stores:[{kind, state,
  generation, recordCount, tombstoneCount, invalidSkipped,
  quarantine:string[], hint}]}`. Copies mode 0600; manifest per SPEC §7;
  corrupt target → quarantine (existing `mutateRecordStore` path) then
  merge; `diagnoseStore` never mutates.
- `tests/core/memoryBackup.test.js` (new) — cases 1–8.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration (happy) | backup → wipe → restore roundtrip | all records back; manifest sha256 matches copied file | temp project store |
| 2 | edge (tombstone) | backup contains record later purged; restore | purged record stays purged (tombstone precedence) | store + purge + restore |
| 3 | edge (corrupt target) | restore onto corrupt records.json | quarantine copy created; merge proceeds; no silent overwrite | corrupted temp store |
| 4 | edge (idempotent) | restore same backup twice | identical store; second run reports duplicates/skips | backup dir |
| 5 | edge (dry-run) | `restoreBackup({dryRun:true})` | plan returned; zero writes (file-hash snapshot) | backup dir + store |
| 6 | edge (corrupt backup) | backup file itself malformed | plan entry `skip`; never written; no throw | sabotaged backup |
| 7 | unit (doctor) | `diagnoseStore` on ok / missing / corrupt stores | typed state + counts + quarantine list + hint; no mutation | three fixture states |
| 8 | edge (permissions) | backup files mode | 0600 (may contain secrets) | created backup |

## Test Files

- `tests/core/memoryBackup.test.js` (new) — cases 1–8.

## Verification Commands

```bash
yarn vitest run tests/core/memoryBackup.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new module, no tests-map entry → new test file satisfies
the ≥1 file floor.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Restore commits only via `mutateMemory` op `restore` — tombstone
      precedence enforced, never resurrected (SPEC FR-009).
- [ ] Corrupt target quarantined before merge; corrupt backup skipped;
      dry-run zero-write; copies 0600.
- [ ] `diagnoseStore` is read-only and reports typed states + hints.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (restore relies on the guarded RMW + quarantine contract) —
  soft: `mutateMemory` op `restore` already exists on main; wave-2
  scheduling is for the hardened guarantee.

## Interfaces

- Consumes: `mutateMemory({kind:'project'|'user',…},{op:'restore',
  payload:{records}})`; `readRecordStore`/`isTombstoned` from
  `recordStore.js`; `buildRuntimePaths`/`buildUserPaths`.
- Produces: `createBackup`/`restoreBackup`/`diagnoseStore` (SPEC §8) —
  consumed by TASK-006 CLI (`memory backup|restore|doctor`).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Backup is an operator lane over whole docs, not a record mutation — it
lives in its own module but every write still commits through
`mutateMemory`, so guard/redaction/tombstone logic is not duplicated.
Default backup location `<memoryRoot>/backups/<ts>/` keeps copies inside
the managed dir; `--out` is the explicit escape. Manifest sha256 lets
restore detect a tampered/corrupt backup file before merging.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
