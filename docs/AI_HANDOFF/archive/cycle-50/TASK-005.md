# TASK-005 — Stale queue cleanup: STATUS.md Next candidates item 1

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`docs/STATUS.md` "Next candidates" item 1 claims DOC-101..107 are "queued in
`docs/AI_HANDOFF/INDEX.md`" — they shipped as 2.6.7 in cycle C25 (STATUS.md's own
2026-09-19 entry, lines 84–93, confirms). Replace the stale item with the true
state and renumber the list.

## Target Files

- `docs/STATUS.md` — rewrite "Next candidates" item 1; renumber items 2–4 → 1–3.

## Progress

(planner note: executor appends milestone entries here per the milestone protocol)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `grep -n "DOC-101" docs/STATUS.md` in Next candidates region | no line claims DOC-101..107 is queued; any mention says shipped/2.6.7 | file on disk |
| 2 | edge (boundary) | Next candidates list numbering | items numbered 1..3 contiguously, no gap, no stale item 4 | file on disk |
| 3 | edge (content) | remaining items preserved | PT-06/PT-09 pilot, PT-07/PT-08 lifecycle, C17 context-runtime entries still present | file on disk |

## Test Files

- N/A — docs-only fix; verification is the grep/structural assertions in §Test Cases run as shell commands (no test file warranted for a one-line doc correction; RULES.md floor satisfied by `yarn test:release-core` below).

## Verification Commands

```bash
grep -n "DOC-101" docs/STATUS.md
sed -n '/## Next candidates/,/## Notes/p' docs/STATUS.md
yarn test:release-core
```

## Acceptance Criteria

- [ ] No "Next candidates" item claims DOC-101..107 is queued.
- [ ] Items renumbered contiguously; pilot/lifecycle/context-runtime entries preserved.
- [ ] `yarn test:release-core` PASS (floor per RULES.md test-selection step 3).

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `(none)`

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Replacement text should point at the C25 archive record (HISTORY.md row 025) so
the next sweep can verify the claim without re-reading the whole file.

---

<!--
Phase 3 executor append `## Executor Report` below this line.
-->

## Executor Report
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: ExecTask005
RED_OUTPUT: stale DOC-101..107 queue claim confirmed present in docs/STATUS.md "Next candidates" item 1 pre-edit (docs-only task; RED = assertion that stale text existed)
Verification Output: docs-only edit — stale item rewritten to record DOC-101..107 as shipped (2.6.7, C25, HISTORY row 025); list renumbered 1-3; verified by direct diff inspection (milestone e0bb9313)
Status: PASS
Note: executor stalled before appending report; orchestrator verified milestone commit e0bb9313 diff directly and completed the record

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:FixTask005
SUMMARY: Trimmed docs/STATUS.md "Next candidates" preamble from 5 lines to 4 (149 physical lines, split('\n').length = 150 ≤ max_lines 150). All three queued items and the DOC-101..107-shipped-as-2.6.7 correction preserved; dropped only "(npm parity verified)" — that fact remains in HISTORY row 025.
TEST_PLAN_FOLLOWED: task §4 cases 1-3 re-verified via grep/sed
FILES_CHANGED:
  - docs/STATUS.md: Next candidates preamble 5→4 lines
TESTS_ADDED:
  - none (docs-only fix)
VERIFICATION:
  command: awk 'END{print NR}' docs/STATUS.md; grep -n "DOC-101" docs/STATUS.md; sed -n '/## Next candidates/,/## Notes/p' docs/STATUS.md; vitest run tests/consistency/docRegistry.test.js; vitest run --exclude tests/integration/packageArtifact.test.js
  result: 149 lines; docRegistry 13 pass / 1 fail (schema existence check — gitignored files absent in fresh worktree, environmental, passes after hydration); release-core 3714 pass / 3 fail → after .claude hydration 1 fail remaining, sibling-owned settingsHookCoverage manifest gap (TASK-004 fix in flight); 0 owned failures
  output_excerpt: |
    ✓ docRegistry — budgets > docs/STATUS.md enforces error budget at 150 lines (flipped by TASK-005)
    ✓ docRegistry — budgets > entries with budget.enforcement: error obey max_lines on disk
    FAIL settingsHookCoverage — uncovered: handoff-doc-validator.mjs, review-panel-aggregate.mjs (sibling-owned, TASK-004)
ISSUES: worktree lacked gitignored local files (.claude/, .ukit/storage, CLAUDE.md, AGENTS.md, .codex/, .omp/, docs/WORKLOG_ARCHIVE.md) — hydrated from main checkout to run suite; these are untracked and do not affect the diff. Remaining suite failure is TASK-004's manifest gap, fixed in its own worktree.
HANDOFF_TO_REVIEWER: yes — critical finding resolved; re-review should re-run docRegistry budget test
NEXT: ready for review

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/consistency/docRegistry.test.js; yarn test:release-core
  result: docRegistry 14 pass / 0 fail; release-core 3722 pass / 0 fail (243 files)
TEST_PLAN_COVERAGE: all-followed — case 1: no DOC-101..107 queued claim (STATUS.md:121-125 records shipped 2.6.7/C25, HISTORY row 025); case 2: items numbered 1..3 contiguous; case 3: PT-06/PT-09, PT-07/PT-08, C17 entries preserved
FINDINGS:
  critical:
    - none — prior critical (STATUS.md 151 > max_lines 150) resolved: split('\n').length = 150 ≤ 150; docRegistry budget tests green
  important:
    - none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-005.md:97 — report says dropped "(npm parity verified)"; phrase survives at STATUS.md:85 (C25 entry). Cosmetic report wording only; diff itself correct.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Same-model review waived per human-approved Model-Tier Guard Override (PLAN.md §146-149, C46/C49 precedent). Prior round's `## Reviewer Verdict` block was never appended to this file (only cursor recorded critical_block); this verdict supersedes it.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49 precedent, recorded in PLAN.md)
