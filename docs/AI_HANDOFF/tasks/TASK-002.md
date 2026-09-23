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

- 2026-09-23T18:05:00+07:00 · milestone: stale-pointer-cleanup · last-green: all 4 verification commands pass (grep exit 1 on stale claim; shipped record at STATUS.md:92; 11 roadmap rows marked; docs:render:check clean) · files: docs/STATUS.md, docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md, docs/AI_HANDOFF/tasks/TASK-002.md · drift: none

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

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:ExecC51T002 (feature-implementer)
- STATUS: DONE

### RED_OUTPUT

```
=== T1: stale claim (expect match now = RED) ===
92:Archive: pruned — see `docs/AI_HANDOFF/HISTORY.md` row 025. Next queued: DOC-201..206 (P2)
exit=0
=== T3: DOC-20 count + shipped marker ===
9
(no "shipped" marker on any DOC-20x/DOC-30x row — matches were unrelated prose)
```

### Verification Output

```
$ grep -n "Next queued: DOC-201..206" docs/STATUS.md
exit=1   # no match — stale claim removed

$ grep -n "DOC-201..206" docs/STATUS.md
92:Archive: pruned — see `docs/AI_HANDOFF/HISTORY.md` row 025. DOC-201..206 (P2) shipped in
93:C28 (HISTORY row 028, 2.6.8); carried P3 follow-ups (DOC-301..305) shipped in C29 (row 029).

$ grep -n "DOC-20" docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md   # rows present + shipped marker
686:| DOC-201 | ... | shipped C28 · 2.6.8 |
687:| DOC-202 | ... | shipped C28 · 2.6.8 |
688:| DOC-203 | ... | shipped C28 · 2.6.8 |
689:| DOC-204 | ... | shipped C28 · 2.6.8 |
690:| DOC-205 | ... | shipped C28 · 2.6.8 |
691:| DOC-206 | ... | shipped C28 · 2.6.8 |
(+ prose refs at 116/126/691 unchanged; DOC-301..305 rows 697-701 marked shipped C29 · 2.6.8)

$ yarn docs:render:check
$ node scripts/docs/render-instructions.mjs --check
Done in 0.21s.   # exit 0
```

### Files Changed

- `docs/STATUS.md` — replaced stale `Next queued: DOC-201..206 (P2)` clause inside the
  C25 close-out entry with the shipped record (C28 / HISTORY 028 / 2.6.8; P3 follow-ups
  C29 / row 029). Rest of the historical entry untouched.
- `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` — added `Status` column to §9 P2 and P3
  tables; all 11 rows marked `shipped C28 · 2.6.8` / `shipped C29 · 2.6.8`. No rows deleted.

### Notes

- Version attribution verified via git history: `537710c5 release: 2.6.8 — code-intel
  plane + memory v2 + docs governance (C26–C29)` — C28 and C29 both shipped under 2.6.8.
- `yarn docs:render:check` initially failed in the worktree because gitignored generated
  files (CLAUDE.md, AGENTS.md, template_project renders) were absent; ran `yarn docs:render`
  to materialize them locally (gitignored — not in diff), then `--check` passed clean.
  Main checkout was already green, confirming no real drift.
- Scope note: P0/P1 tables left unmarked per task scope (P2/P3 only); they are also
  shipped (C24/C25) but annotating them was not requested.

HANDOFF_TO_REVIEWER: yes — per handoff pipeline.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:ExecC51T002) — same-model; proceeding per PLAN.md human-approved Model-Tier Guard Override (gateway binds all tiers to devin/swe-2)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: grep -n "Next queued: DOC-201..206" docs/STATUS.md; grep -n "DOC-201..206" docs/STATUS.md; grep -n "DOC-20"/"DOC-30" docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md; yarn docs:render:check
  result: 4/4 pass — stale claim absent (exit 1); shipped record at STATUS.md:92-93; 11/11 P2+P3 rows marked shipped; render:check exit 0
TEST_PLAN_COVERAGE: all-followed — T1 stale-claim absence, T2 shipped-record presence, T3 row-count/marker all verified; RED_OUTPUT contains real pre-edit grep output (line 92 match, exit=0)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md:660-678 — P0/P1 tables lack the Status column while P2/P3 have it; out of scope per task, cosmetic only, no re-queue risk since no queue pointer references them.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Version attribution independently verified — release commit 537710c5 "2.6.8 … (C26–C29)" covers both C28 and C29; 2.6.9 was C30. No other "Next queued" pointers remain in docs/; root cause (re-queue source) fully closed.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49/C50 precedent, recorded in PLAN.md)
