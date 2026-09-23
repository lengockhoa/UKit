# TASK-002 — stale DOC-201..206 queue pointer cleanup

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, FR-003
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Remove the stale `Next queued: DOC-201..206 (P2)` pointer in `docs/STATUS.md`
(the line that made the C51 sweep re-queue already-shipped work) and annotate
the roadmap §9 P2/P3 rows as shipped so the table stops being a re-queue
source. Same defect class as C50 TASK-005.

## Target Files

- `docs/STATUS.md` — line ~92: correct the `Next queued: DOC-201..206 (P2)`
  clause inside the C25 close-out entry to record that DOC-201..206 shipped in
  C28 (HISTORY row 028); keep the rest of the historical entry intact.
- `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` — §9 P2 table (DOC-201..206) and
  P3 table (DOC-301..305): add a shipped marker (cycle + version) per row so
  the backlog is no longer a re-queue source. Do not delete rows.

## Progress

<!-- executor appends milestone entries per taskProgressGuard contract -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | stale queue claim removed | `grep -n "Next queued: DOC-201..206" docs/STATUS.md` → no match | file edited |
| 2 | edge (boundary) | shipped status still recorded | `grep -n "DOC-201..206" docs/STATUS.md` → matches a shipped/C28 record, not a queue claim | file edited |
| 3 | edge (content) | roadmap rows annotated not deleted | `grep -c "DOC-20" docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` unchanged count; shipped marker present | file edited |

## Test Files

- No new test file — verification is grep-based on the two edited docs.
  (Docs-only task; the "test" is the absence of the stale claim + presence of
  the shipped marker, both mechanically checkable.)

## Verification Commands

```bash
grep -n "Next queued: DOC-201..206" docs/STATUS.md   # expect: no match (exit 1)
grep -n "DOC-201..206" docs/STATUS.md                # expect: shipped/C28 record remains
grep -n "DOC-20" docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md   # expect: rows present + shipped marker
yarn docs:render:check                               # docs-generation invariant still green
```

## Acceptance Criteria

- [ ] `grep "Next queued: DOC-201..206" docs/STATUS.md` returns no match.
- [ ] STATUS.md still records DOC-201..206 as shipped (C28 / HISTORY 028).
- [ ] Roadmap §9 P2 + P3 rows carry a shipped marker; no row deleted.
- [ ] UTF-8/LF and surrounding prose preserved; only the stale clause edited.
- [ ] `yarn docs:render:check` exits 0.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `(none)` — prose edits only; no symbol consumed by other tasks.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2

The stale line sits inside the historical C25 close-out entry (STATUS.md ~92).
Edit ONLY the `Next queued:` clause — the rest of that entry is accurate
history and must stay. Roadmap annotation adds a shipped column/marker; do
not remove rows (history preserved). This prevents a third stale-queue cycle.

---

<!--
Phase 3 executor append `## Executor Report` below this line.
Phase 4 reviewer append `## Reviewer Verdict` below Executor Report.
Executor Report MUST open with EXECUTOR_TOOL / EXECUTOR_MODEL /
EXECUTOR_SUBAGENT / RED_OUTPUT (FR-013).
-->
