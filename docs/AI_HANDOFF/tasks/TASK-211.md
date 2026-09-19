# TASK-211 — Bug-doc consolidation (DOC-205)

- Status: `ready`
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
