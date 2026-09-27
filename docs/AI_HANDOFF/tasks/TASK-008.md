# TASK-008 — Advisor report consolidation + STATUS.md pointer

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008, §7, §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Consolidate the cycle's findings into a readable `ADVISOR_REPORT.md` (per-mechanism decisions +
phase plan + backlog summary + routing-taxonomy answer), and append one dated C83 pointer block to
`docs/pstack/STATUS.md`. This is consolidation, not new analysis.

## Target Files

- `docs/pstack/c82/ADVISOR_REPORT.md` (new) — consolidated report.
- `docs/pstack/STATUS.md` — append ONE dated `## C83 — pstack advisor study` block; no other edits.
- Read-only inputs: all other `docs/pstack/c82/*.md` deliverables.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Decisions` + `## Roadmap` + `## Backlog` sections; STATUS.md has C83 block | `test -f` + 3×`grep -q` + `grep -q 'C83' docs/pstack/STATUS.md` | all c82 docs on disk |
| 2 | doc-contract-edge | all 13 mechanism decisions named | `grep -cE 'M(0[1-9]\|1[0-3])'` ≥ 13 in Decisions section — every gap row summarized | doc written |
| 3 | doc-anti-pattern | no new claims beyond source docs | report contains no status strings absent from GAP_ANALYSIS (no upgraded verdicts); cross-check `grep -c 'unverified'` in report ≤ count in audit+gap combined | doc written |
| 4 | doc-contract-edge | STATUS.md single-block append | `git diff docs/pstack/STATUS.md` shows only added lines (no deletions of prior content) | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/ADVISOR_REPORT.md
for s in '## Decisions' '## Roadmap' '## Backlog'; do grep -q "$s" docs/pstack/c82/ADVISOR_REPORT.md || echo "MISSING: $s"; done
grep -cE 'M(0[1-9]|1[0-3])' docs/pstack/c82/ADVISOR_REPORT.md        # >= 13
grep -q 'C83' docs/pstack/STATUS.md
grep -qE 'docs/pstack/c82/' docs/pstack/STATUS.md                     # pointer to the dir
git diff --numstat docs/pstack/STATUS.md                             # only additions
git status --porcelain -- src scripts bin .claude template_project | wc -l   # = 0
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Report summarizes all 13 mechanism decisions, the 5-phase plan, backlog groups, and the
      direct-path-vs-handoff conflation answer.
- [ ] `STATUS.md` diff is append-only, one dated block.
- [ ] No file outside `docs/pstack/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-007

## Interfaces

- Consumes: all `docs/pstack/c82/*.md` (audit, measurement, gap analysis, arch spec, backlog,
  eval matrix, roadmap — `BL-`/`P<nn>`/`M<nn>` IDs).
- Produces: `docs/pstack/c82/ADVISOR_REPORT.md`; `## C83` block in `docs/pstack/STATUS.md`.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Report is for the owner — lead with decisions + what to fund first, details link into the c82 docs.
Keep under ~200 lines; it is a summary surface, not a copy of the corpus.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
