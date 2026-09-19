# TASK-211 — Bug-doc consolidation (DOC-205)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-009, FR-010
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Consolidate the four `docs/BUG*` files into `docs/BUG_INDEX.md` as the single bug register (register entries first — the hotspot parser reads `Files changed:` lines — then `## Bugfix SOP`, `## Intake Template`, `## Metrics Baseline` sections); reduce BUGFIX/BUG_TEMPLATE/BUG_METRICS to ≤6-line redirect stubs in repo and `templates/docs/`; remove the unreachable `liveAlias` branch in `docArchiveLinks.test.js` (carried C25 follow-up).

## Target Files

- `docs/BUG_INDEX.md` — absorb SOP (from BUGFIX.md), intake template (BUG_TEMPLATE.md), metrics schema (BUG_METRICS.md); keep existing entry format + seed samples intact
- `docs/BUGFIX.md`, `docs/BUG_TEMPLATE.md`, `docs/BUG_METRICS.md` — ≤6-line stubs → pointer to BUG_INDEX.md
- `templates/docs/BUG_INDEX.md` — same consolidation for the shipped copy
- `templates/docs/BUGFIX.md`, `templates/docs/BUG_TEMPLATE.md`, `templates/docs/BUG_METRICS.md` — same stubs
- `tests/consistency/docArchiveLinks.test.js` — remove unreachable `liveAlias` branch (~line 64), keep offender-detection behavior identical
- `tests/consistency/bugDocs.test.js` — NEW (section-presence + stub assertions; keeps `docContracts.test.js` single-owner under TASK-209)

(No `manifests/platform.full.yaml` / `documentation.yaml` edits — all four files keep existing entries.)

## Progress

<!-- append milestone entries per handoff.milestoneIntervalMin -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | consolidated `docs/BUG_INDEX.md` contains `## Bugfix SOP`, `## Intake Template`, `## Metrics Baseline`, `Files changed:` | all four markers present | real file |
| 2 | regression | hotspot parser fixture (`tests/index/indexing.test.js` BUG_INDEX cases) | existing tests still pass — register format unchanged | existing fixtures |
| 3 | edge (stub) | each stub file ≤6 lines and links `docs/BUG_INDEX.md` | line count + pointer assertion | real stubs |
| 4 | edge (template parity) | `templates/docs/` BUG files mirror repo consolidation | same section markers + stubs | template files |
| 5 | edge (dead branch) | `docArchiveLinks.test.js` offenders logic unchanged for real bad link | removing `liveAlias` keeps `PROJECT_IMPORTANT_SPEC.md` live-alias detection working (it exists on disk) | existing test suite |

## Test Files

- `tests/consistency/bugDocs.test.js` — NEW, section-presence + stub cases (do NOT edit `docContracts.test.js` — TASK-209 owns it this wave)
- `tests/index/indexing.test.js` — existing suite is the regression net (no edit expected)

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/consistency/bugDocs.test.js tests/index/indexing.test.js tests/consistency/docArchiveLinks.test.js tests/consistency/docRegistry.test.js
grep -c "^## " docs/BUG_INDEX.md && wc -l docs/BUGFIX.md docs/BUG_TEMPLATE.md docs/BUG_METRICS.md
```

## Acceptance Criteria

- [ ] `docs/BUG_INDEX.md` is the single consolidated bug doc; index input preserved (`Files changed:` syntax intact).
- [ ] Three stubs ≤6 lines each in `docs/` and `templates/docs/`.
- [ ] `docArchiveLinks.test.js` dead branch removed; suite green.
- [ ] No regression in `tests/index/` or `tests/consistency/`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 0, parallel with TASK-209 (disjoint files).

## Interfaces

- Consumes: `(none)`.
- Produces: consolidated `docs/BUG_INDEX.md` section names — `## Bugfix SOP`, `## Intake Template`, `## Metrics Baseline` — stable for doc links. Hotspot parser contract unchanged: entries keep `- Files changed: <paths>` lines.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

---

## Executor Report

- EXECUTOR_TOOL: Claude Code / EXECUTOR_MODEL: claude-sonnet-4-6 / EXECUTOR_SUBAGENT: none / RED_OUTPUT: see below

- Date: 2026-09-19
- Files changed:
  - `docs/BUG_INDEX.md` — absorbed `## Bugfix SOP`, `## Intake Template`, `## Metrics Baseline` (register entries + `Files changed:` lines kept first/intact)
  - `docs/BUGFIX.md`, `docs/BUG_TEMPLATE.md`, `docs/BUG_METRICS.md` — 3-line redirect stubs
  - `templates/docs/BUG_INDEX.md` — same consolidation (template-variant content)
  - `templates/docs/BUGFIX.md`, `templates/docs/BUG_TEMPLATE.md`, `templates/docs/BUG_METRICS.md` — 3-line stubs
  - `tests/consistency/docArchiveLinks.test.js` — removed unreachable `liveAlias` branch (~line 64); offender detection unchanged (candidate existence check)
  - `tests/consistency/bugDocs.test.js` — NEW, 8 tests (section markers + stub assertions, repo + templates)

### RED_OUTPUT (before implementation)

```
 FAIL  tests/consistency/bugDocs.test.js (8 tests | 8 failed)
   missing marker: ## Bugfix SOP / ## Intake Template / ## Metrics Baseline
   docs/BUGFIX.md must be ≤6 lines: expected 40 to be less than or equal to 6
   templates/docs/BUG_METRICS.md must be ≤6 lines: expected 7 to be less than or equal to 6
   ... (all 8 cases red)
```

### Verification output (GREEN)

```
vitest run tests/consistency/bugDocs.test.js tests/index/indexing.test.js tests/consistency/docArchiveLinks.test.js
 Test Files  3 passed (3)
      Tests  89 passed (89)

grep -c "^## " docs/BUG_INDEX.md → 5
wc -l docs/BUGFIX.md docs/BUG_TEMPLATE.md docs/BUG_METRICS.md → 3 / 3 / 3
```

### Deviations / notes

- `tests/consistency/docRegistry.test.js` has 1 failure — `entry path '.ukit/README.md' does not exist on disk`. Verified **pre-existing**: same failure reproduces on a clean `git stash` of this worktree (`.ukit/` runtime files are gitignored and absent in the worktree). Not caused by this task; no registry edits were in scope.
- Templates `BUG_INDEX.md` uses the shipped template-variant content (its own SOP/intake/metrics text), matching pre-existing template/repo drift — both copies now carry identical section names.


## Reviewer Verdict

- REVIEWER_MODEL: kimi-k2.5 (Moonshot AI) — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 879dc94

### Verification (fresh re-runs on main)

- `vitest run tests/consistency/bugDocs.test.js tests/index/indexing.test.js tests/consistency/docArchiveLinks.test.js` → 89/89 PASS on merged main (executor's docRegistry worktree failure was env-seeding, confirmed resolved).
- `grep -c "^## " docs/BUG_INDEX.md` → 5 sections: Entry format, Seed samples, Bugfix SOP, Intake Template, Metrics Baseline. Register entries first; `Files changed:` lines intact at lines 10/22/30 — hotspot parser shape preserved (indexing.test.js 76/76 green).
- `wc -l` stubs: 3/3/3 lines in both `docs/` and `templates/docs/` (≤6 ✓); stubs point to BUG_INDEX.md (FR-009 wording ✓).
- `docArchiveLinks.test.js` liveAlias dead branch removed; 5/5 tests pass — offender detection unchanged.

### Findings

- Template `BUG_INDEX.md` legitimately uses shipped-variant content (pre-existing repo↔template drift, documented); section names identical — consistent with FR-009.
- No registry edits needed (all four files keep existing entries) — matches task spec.
- Consolidation is verbatim-ish as FR-009 permits; no content loss detected (SOP decision tree, intake fields, metrics schema all present).
