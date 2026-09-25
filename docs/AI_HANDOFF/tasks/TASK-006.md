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
