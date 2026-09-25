# TASK-006 — CLI wiring: backup / restore / doctor / migrate --dry-run (M04-J1d)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011; §9; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Expose the W4 operator surfaces on the CLI: `ukit memory backup`,
`ukit memory restore <backupDir> [--dry-run]`, `ukit memory doctor`
(project + `--user`), and `ukit memory v2 migrate --dry-run` printing the
per-record plan summary. Output is counts/ids/paths only — never record
bodies.

## Target Files

- `src/cli/commands/memory.js` — add subcommands `backup` (`--user`,
  `--out <dir>`), `restore <dir>` (`--dry-run`, `--user`), `doctor`
  (`--user`), and extend `v2 migrate` with `--dry-run` plan output
  (action counts + ids per action). Update help text. All output
  redacted to counts/ids/paths.
- `tests/cli/memoryCommand.test.js` — extend: cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration (happy) | `memory backup --out <dir>` on fixture store | backup dir + manifest created; output prints dir + counts | temp project store |
| 2 | integration (happy) | `memory doctor` on ok store | `state=ok` line + counts; exit 0 | temp store |
| 3 | edge (doctor corrupt) | corrupt records.json | `state=corrupt` + quarantine path + hint; no mutation | corrupted store |
| 4 | edge (dry-run) | `memory restore <dir> --dry-run` and `v2 migrate --dry-run` | plan summary printed; zero writes (file-hash snapshot) | backup dir / legacy fixture |
| 5 | edge (redaction) | all new subcommand outputs | no record body text in stdout | fixture with known text |
| 6 | edge (misuse) | `restore` without dir; `backup --out` without value | usage error, exit≠0, no writes | CLI invocation |

## Test Files

- `tests/cli/memoryCommand.test.js` — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/cli/memoryCommand.test.js
node bin/ukit memory doctor --help 2>/dev/null || node bin/ukit memory help
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: tests-map.json maps `src/cli/commands/memory.js` →
`tests/cli/memoryCommand.test.js` (also memoryScopeBinding,
memoryWriteGuard — run if dispatch changes touch those lanes).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] `backup`/`restore`/`doctor`/`v2 migrate --dry-run` work against
      temp stores; output is counts/ids/paths only (SPEC §9, FR-011).
- [ ] `doctor` never mutates; dry-run flags write nothing.
- [ ] Final-wave perf assertion: run `memory-bench.mjs` medium tier on the
      post-W4 tree and record CLI p95 in the Executor Report — must be
      ≤150ms (G3 signed budget); regression beyond budget is blocking.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`runMigration` plan output for `v2 migrate --dry-run`).
- TASK-004 (`createBackup`/`restoreBackup`/`diagnoseStore`).

## Interfaces

- Consumes: `createBackup`/`restoreBackup`/`diagnoseStore` from
  `storeBackup.js` (TASK-004, SPEC §8); `runMigration(projectRoot,
  {dryRun:true}).plan` (TASK-001); existing `extractFlag` helper and
  subcommand dispatch in `memory.js`.
- Produces: CLI surface only — no downstream code consumer.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Keep dispatch style consistent with existing subcommands (early
`if (subcommand === …)` blocks, `extractFlag` for valued flags).
`doctor` output format per SPEC §9: one line per store
(`project: ok generation=12 records=140 tombstones=3 quarantine=0`) +
hint line when state ≠ ok. `--user` targets the user store via
`homeDir`; omitting it targets the project store.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (ManagingAntelope) / RED_OUTPUT: `Tests 12 failed | 39 passed` — all 7 new cases failed with `Unknown memory subcommand: backup|restore|doctor` (5 baseline failures unrelated, verified via `git stash` rerun: 5 failed | 39 passed pre-change).

### Changes
- `src/cli/commands/memory.js`: added `runMemoryStoreOps` lane — `backup [--out <dir>] [--user]`, `restore <dir> [--dry-run] [--user]`, `doctor [--user]` — consuming `createBackup`/`restoreBackup`/`diagnoseStore` from `storeBackup.js`. Dispatch moved before the runtime gate so `doctor` reports `state=missing` on projects without a store; help check also precedes the gate. `v2 migrate --dry-run` now prints per-action counts (`add=N skip=N …`) + per-record `action id (source) — reason` lines. Help text updated. All output is counts/ids/paths only.
- `tests/cli/memoryCommand.test.js`: new `memory backup/restore/doctor` describe — 7 tests covering cases 1–6 (backup manifest+counts, doctor ok/corrupt+quarantine-path+hint+no-mutation, restore/migrate dry-run zero-writes via dir-hash snapshot, redaction of record bodies, misuse errors).

### Verification
- `vitest run tests/cli/memoryCommand.test.js`: 46 passed / 5 failed — the 5 failures are identical to the pre-change baseline (`git stash` verified: search/recall/compact/convention-count/v2-list, unrelated retrieval lanes).
- `vitest run tests/cli/memoryScopeBinding.test.js tests/cli/memoryWriteGuard.test.js`: 10 passed / 1 failed — same failure exists on baseline (scope-binding search), unrelated.
- `node bin/ukit memory help`: prints new subcommand lines; `git diff --check`: clean.
- Perf gate (G3 budget): `memory-corpus.mjs --tier medium` (2000 records) + `memory-bench.mjs --variants lexical,inverted --runs 9` → CLI surface p95: cold=82ms, warm=80ms — **≤150ms PASS**. (inproc: lexical p95=2.70ms, inverted p95=0.53ms.)

### Notes
- `restore` passes `homeDir` through so user-store entries in a manifest restore to the configured home; `--user` restricts backup/doctor to the user store.
- Changes left UNCOMMITTED per contract.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 — EXECUTOR_MODEL: devin/swe-2 (same tier; standing Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override, human-approved 2026-09-25, applies)
- VERIFICATION_RERUN: `yarn vitest run tests/cli/memoryCommand.test.js` → 46 passed / 5 failed — the 5 failures are the identical pre-change baseline (search/recall/compact/convention-count/v2-list retrieval lanes), unrelated to this diff; all 7 new TASK-006 tests pass. `node bin/ukit memory help` prints new subcommands; `git diff --check` clean. Perf gate independently re-run: `memory-corpus.mjs --tier medium` (2000 records) + `memory-bench.mjs --variants lexical,inverted --runs 9` → CLI surface p95 cold=82ms warm=83ms — **≤150ms PASS** (G3 budget confirmed, not rubber-stamped).
- FINDINGS:
  - Dispatch ordering correct: operator lane runs before the runtime gate so `doctor` reports `state=missing` on uninstalled projects; `--user` is stripped before `rest` so flag semantics stay clean.
  - `doctor` is strictly read-only (verified by test asserting byte-identical corrupt file); `restore --dry-run` and `v2 migrate --dry-run` write nothing (dir-hash snapshot tests).
  - Redaction holds: all new output is counts/ids/paths; test asserts record body text absent across backup/doctor/restore/migrate lanes.
  - `v2 migrate --dry-run` prints per-action counts + `action id (source) — reason` per record — matches SPEC §9/FR-011.
  - Minor (non-blocking): `restore` joins all non-`--dry-run` positionals into the dir path, so an unknown flag (e.g. `--force`) would be silently absorbed into the path rather than rejected; fails safe (nonexistent dir) but could error more clearly.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52–C59 precedent). Reviewer independently re-ran Verification Commands including the p95 perf gate.
