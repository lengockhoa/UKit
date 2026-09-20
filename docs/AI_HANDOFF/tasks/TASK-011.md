# TASK-011 — Archive the three remediated AI_REPORT files

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §4 (#28), §7 wave 4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-013, §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Move the three remediated 2026-09-20 reports out of `docs/AI_REPORT/` into
`docs/AI_REPORT/archive/`, matching the convention `docs/STATUS.md` already documents for
the PERFORMANCE report, so the live report directory only holds open work.

## Target Files

- `docs/AI_REPORT/2026-09-20-AUDIT_SCAN_BUGS.md` — moved to `docs/AI_REPORT/archive/`
- `docs/AI_REPORT/2026-09-20-CORRECTNESS.md` — moved to `docs/AI_REPORT/archive/`
- `docs/AI_REPORT/2026-09-20-OBSERVABILITY.md` — moved to `docs/AI_REPORT/archive/`
- `docs/STATUS.md` — record the three moves and their resolving cycles

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

Test plan: N/A — lý do: this task moves three files and updates one status line; there is no
behavioural surface to unit-test. Verification is by exact shell commands (below), which the
reviewer re-runs fresh.

| # | Loại | Tên check | Expected | Pre-state |
|---|------|-----------|----------|-----------|
| 1 | happy | no report remains at the top level | `ls docs/AI_REPORT/*.md` reports no such file | pre-move tree with three reports |
| 2 | happy | all three files exist under `archive/` | each `test -f docs/AI_REPORT/archive/<name>` exits 0 | moved tree |
| 3 | edge | the three pre-existing archive entries are untouched | `ls docs/AI_REPORT/archive/` shows 6 files (3 pre-existing + 3 moved), names of the pre-existing three unchanged | archive already holds `2026-09-20-AI_FREEZE_AUDIT.md`, `2026-09-20-PERFORMANCE.md`, `2026-09-20-perf-measure.md` |
| 4 | regression | document-integrity checks still pass after the move | `node scripts/docs/render-instructions.mjs --check` exits 0 | any repo-side references to the old paths |
| 5 | edge | moved content is unchanged (rename, not rewrite) | byte-identical to the pre-move content | `git diff --cached` shows renames, not edits |

## Test Files

- N/A — no test file. Verification is the shell block below, re-run fresh by the reviewer.

## Verification Commands

```bash
git mv docs/AI_REPORT/2026-09-20-AUDIT_SCAN_BUGS.md docs/AI_REPORT/archive/2026-09-20-AUDIT_SCAN_BUGS.md
git mv docs/AI_REPORT/2026-09-20-CORRECTNESS.md docs/AI_REPORT/archive/2026-09-20-CORRECTNESS.md
git mv docs/AI_REPORT/2026-09-20-OBSERVABILITY.md docs/AI_REPORT/archive/2026-09-20-OBSERVABILITY.md
ls docs/AI_REPORT/*.md ; ls docs/AI_REPORT/archive/
node scripts/docs/render-instructions.mjs --check
```

## Acceptance Criteria

- [ ] All three files are moved (git records renames) and no report remains at `docs/AI_REPORT/*.md`.
- [ ] The three previously archived reports are untouched.
- [ ] Moved files are byte-identical to their pre-move content — a move, never a rewrite.
- [ ] `docs/STATUS.md` records the three moves and which cycle resolved each report.
- [ ] `node scripts/docs/render-instructions.mjs --check` passes.
- [ ] Any repo reference to the old top-level paths is repointed to `archive/`.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004, TASK-005, TASK-006, TASK-007, TASK-008, TASK-009, TASK-010 (archiving is the cycle's final step: every finding these reports raise must be fixed and reviewed first, or the archive would claim remediation that did not happen)

## Interfaces

- Consumes: the completion state of every fix task in the cycle.
- Produces: `docs/AI_REPORT/archive/` holding the three remediated reports; the live `docs/AI_REPORT/` directory cleared of them.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 4 target files exceeds `maxTargetFiles=3`, and 4
verification commands (4.0 min) are within thresholds. Deliberate dismissal under RULES.md
"Task Gate": three of the four targets are the moved report files themselves, which are
`git mv` operations carrying no logic, plus `docs/STATUS.md`. Splitting the moves would
produce tasks with nothing to test.

This is the only task that intentionally depends on the whole wave 1-3 set — it is the
cycle's closing step, and the SPEC makes archival conditional on the findings actually
being fixed (§2, FR-013).

Reference-repointing note: `docs/STATUS.md` is the only live doc that names the PERFORMANCE
report's archive path. If any other live doc or test still points at a top-level report
path, repoint it in this task, but do NOT rewrite historical entries in `docs/WORKLOG.md`
or `docs/AI_HANDOFF/HISTORY.md` — those are append-only history (SPEC §3).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
