# TASK-005 — SQLite viability spike (M03-03)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009, FR-010; §7; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `scripts/bench/sqlite-spike.mjs`: a prototype-only probe matrix that
answers the SQLite runtime/packaging questions for gate G3 — `node:sqlite`
availability across Node ≥20, WAL behavior, busy-timeout under a second
writer, concurrent-writer burst, backup, schema migration roundtrip, file
footprint vs JSON, license. Every cell gets an explicit verdict; nothing
touches repo stores or `package.json`.

## Target Files

- `scripts/bench/sqlite-spike.mjs` (new) — CLI `--out <file.json>`
  (required; `<file>.md` sibling), `--wal-dir <dir>` (optional target for
  the WAL/network-FS probe; default = mkdtemp local dir). Probe cells per
  SPEC FR-009: `node-sqlite-availability` (import + version-gating note:
  Node 20.x requires `--experimental-sqlite`, ≥22.5 unflagged,
  experimental-warning status), `open-create`, `wal-mode` (set + verify
  `journal_mode`), `busy-timeout` (second writer holds write lock; first
  writer with `busy_timeout` waits vs fails), `concurrent-writers` (2
  processes × N inserts → expected row count, 0 lost), `backup`
  (`node:sqlite` `backup()` snapshot → reopened copy row-count equal),
  `migration-roundtrip` (create→alter→read), `footprint` (db file bytes vs
  equivalent JSON bytes for the same synthetic rows), `license` (static
  note: SQLite public domain, `node:sqlite` bundled — no new dependency).
  Cell verdicts `tested|unsupported|failed` + detail string; any import
  failure → all cells `unsupported`, exit 0 (verdicts are data). Writes
  only under mkdtemp/`--wal-dir`; cleans up temp dirs.
- `tests/bench/sqliteSpike.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration (happy) | spike on current Node (≥22.5) | report.json parses; every FR-009 cell present with verdict `tested` (or `unsupported` with reason); env block | local temp dir |
| 2 | edge (unsupported) | `node:sqlite` import fails (mocked) | all cells `unsupported`; exit 0; report still written | import failure injected |
| 3 | edge (wal-dir) | `--wal-dir` pointing at unwritable/unsupported target | `wal-mode`/`busy-timeout` cells `failed` + detail; no crash | bad dir |
| 4 | edge (isolation) | repo tree + `package.json` untouched | no writes outside temp/`--wal-dir`; no dependency changes | run in repo cwd |
| 5 | edge (concurrent) | concurrent-writers cell | expected row count persisted; 0 lost (or `failed` with detail — recorded as data) | local temp dir |
| 6 | unit (schema) | report.md sibling | markdown cell table + summary line | completed run |

## Test Files

- `tests/bench/sqliteSpike.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/bench/sqliteSpike.test.js
node scripts/bench/sqlite-spike.mjs --out /tmp/c59-spike-t005.json
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new bench script has no tests-map entry → new test file +
smoke command are the selection (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Every FR-009 cell present with explicit `tested|unsupported|failed`
      verdict — no silent skips.
- [ ] Prototype-only: temp-dir writes; no `src/`/`package.json` changes;
      nothing on the default path (SPEC FR-010).
- [ ] Node 20 flag requirement recorded as data in the availability cell.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 3, parallel with TASK-004 (disjoint files).

## Interfaces

- Consumes: `node:sqlite` (dynamic import, gated); no repo modules.
- Produces: spike report `{env, cells:{<probe>:{verdict, detail}},
  summary}` per SPEC §7 — consumed by TASK-006 (gate).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
`node:sqlite` is the only permitted substrate — external binaries and
`better-sqlite3` would be new runtime deps, which is exactly what G3 must
adjudicate (SPEC §14). The Node 20.x `--experimental-sqlite` requirement is
itself a spike finding: if the supported floor can't run it unflagged, that
weighs against SQLite in the ADR. Network-FS stays `unsupported` unless a
real `--wal-dir` target is provided — honest W0 unknown, not claimed.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer / RED_OUTPUT: `Test Files 1 failed (1) · Tests 6 failed (6)` (script absent — spawnSync exit non-zero, all 6 cases fail)

- Status: `done` — implemented `scripts/bench/sqlite-spike.mjs` + `tests/bench/sqliteSpike.test.js`.
- TDD: RED confirmed by moving the script aside (6/6 fail), restored → GREEN 6/6.
- Verification: `vitest run tests/bench/sqliteSpike.test.js` → 6/6 pass; `node scripts/bench/sqlite-spike.mjs --out /tmp/c59-spike-t005.json` → exit 0, `cells=9 tested=8 unsupported=1 failed=0`; `git diff --check` clean.
- Findings (data for G3): Node v22.22.1 — `node:sqlite` unflagged but emits ExperimentalWarning; WAL verified; busy_timeout=5000 waited ~1.5s under a second writer; 2×25 concurrent inserts persisted 50/50, lost=0; `DatabaseSync.backup()` **not present** on this Node → cell `unsupported`; migration roundtrip ok; footprint 500 rows: sqlite 61440B vs json 47311B (ratio 1.30); license public-domain/no new dep.
- Implementation note: concurrent CREATE TABLE / `journal_mode=WAL` from two processes races with `database is locked` (not covered by busy_timeout) — parent creates schema+WAL before spawning writers; that race itself is recorded behavior.
- Isolation (FR-010): writes only under mkdtemp/`--wal-dir`; spike files prefixed `ukit-spike-` and cleaned up; repo tree + package.json untouched (case 4 asserts git status parity). No `src/` changes. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override, human-approved) applies.
- VERIFICATION_RERUN: PASS — `yarn vitest run tests/bench/sqliteSpike.test.js` 6/6; `node scripts/bench/sqlite-spike.mjs --out /tmp/c59-spike-t005-review.json` exit 0, cells=9 tested=8 unsupported=1 failed=0; `git diff --check` clean.
- FINDINGS:
  - All 9 FR-009 cells implemented with explicit `tested|unsupported|failed` verdicts; import failure → all-unsupported + exit 0 honored (case 2 verified).
  - Isolation (FR-010) real: mkdtemp-only writes, `ukit-spike-` prefix cleanup in `--wal-dir`, case 4 asserts git-status parity — verified passing.
  - busy-timeout probe correctly waits on holder 'locked' signal with SIGKILL fallback; concurrent-writers setup-ordering race documented and handled (parent creates schema+WAL first).
  - `backup` cell honestly reports `unsupported` on Node v22.22.1 (DatabaseSync.backup absent) — good data for G3.
  - MINOR (non-blocking): `createdInWalDir` array in main() is populated but never read — dead variable; `--wal-dir` cleanup deletes any pre-existing `ukit-spike-*` entries in a user dir (acceptable for a spike, worth noting).
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
