# TASK-004 — Safe backup/restore + corruption diagnostic (M04-J1c)

- Status: `pending_review`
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

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (TenderSnipe) / RED_OUTPUT: `FAIL tests/core/memoryBackup.test.js — Failed to load url ../../src/core/memory/storeBackup.js … Does the file exist?` (0 tests collected)
- Status: `pending_review`
- Date: 2026-09-25

### What changed

- `src/core/memory/storeBackup.js` (new): `createBackup` (timestamped dir under `<memoryRoot>/backups/` or `outDir`; byte-identical copies mode 0600; manifest `{version:1, createdAt, stores:[{kind, state, generation, recordCount, tombstoneCount, sha256, file}]}`; corrupt store copied but marked `state:'corrupt'`), `restoreBackup` (manifest + sha256 + JSON-shape verification → plan `skip` for tampered/malformed files; merges via `mutateMemory` op `restore`; one retry after `corrupt` status; `dryRun` returns plan with zero writes; `restored/skipped/plan[]` result), `diagnoseStore` (read-only typed states + counts + quarantine listing + hints; user store included when `homeDir` given).
- `src/core/memory/mutateMemory.js` (1 line): `mutateRecordStore` now receives `{ onCorrupt: op === 'restore' ? 'quarantine-empty' : undefined }` — the existing explicit-restore escape hatch, so a corrupt target is quarantined and merged in one call instead of requiring a retry. All other ops unchanged (still fail closed).
- `tests/core/memoryBackup.test.js` (new): cases 1–8 + includeUser coverage.

### Verification

- `vitest run tests/core/memoryBackup.test.js` → 9/9 PASS (RED first: module missing).
- Regression: `memoryLifecycle` 6/6, `recordStoreDurability`, `memoryRmwStress` 4/4, `userMemory` 7/7 — all PASS.
- `git diff --check` clean. Changes left UNCOMMITTED.

### Notes

- Tombstone precedence, fingerprint dedupe, and guard redaction are enforced inside `mutateMemory` op `restore` — not duplicated in storeBackup.
- `diagnoseStore` reads via `readRecordStore` only; verified zero-mutation via file-hash snapshot on a corrupt store.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md, OVERRIDE_APPROVED_BY: human) recorded and applied.
- VERIFICATION_RERUN: `yarn vitest run tests/core/memoryBackup.test.js` → 9/9 PASS; `git diff --check` clean.
- FINDINGS:
  - Restore commits only via `mutateMemory` op `restore`; tombstone precedence verified by case 2 (purged record stays purged).
  - Corrupt target: `onCorrupt:'quarantine-empty'` scoped to op `restore` only — all other ops still fail closed; single bounded retry, no loop.
  - sha256 + JSON-shape verification before any write; tampered/malformed backup → plan `skip`, never partial merge (case 6).
  - dry-run zero-write proven by hashTree snapshot (case 5); idempotent re-restore byte-identical via no-op early return (case 4).
  - Copies + manifest mode 0600 (case 8); `diagnoseStore` read-only — hashTree unchanged on corrupt store (case 7).
  - Minor (non-blocking): manifest entries with `sha256:null` skip hash verification — acceptable, v1 writer always sets it when `file` is set.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
