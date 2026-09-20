# TASK-236 — Final report + regression verification

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §4, §5, §6
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4 (FR-004), §5 (FR-005)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Assemble `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md` from findings + fix results,
run the full regression net, and record before/after numbers proving the speedup
with quality preserved.

## Target Files

- `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md` — NEW, sole owner (SPEC §4 section list)
- `docs/WORKLOG.md` — one cycle entry

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | report contains all SPEC §4 sections | 7 sections present, findings table non-empty | generated report |
| 2 | edge | a finding with status deferred | report lists it under Remaining risks with reason | findings fixture |
| 3 | regression | full `yarn test` green post-fix | 0 failures | repo state after wave 2 |

## Test Files

- `tests/handoff/c33/reportContract.test.js` — validates report sections + findings coverage.

## Verification Commands

```bash
yarn test tests/handoff/c33/
yarn test
node -e "const f=require('./docs/AI_REPORT/perf-findings.json');console.log(f.findings.length+' findings covered')"
```

## Acceptance Criteria

- [ ] Report exists at `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md` with all SPEC §4 sections.
- [ ] Every perf-findings.json row appears in the findings table with a verdict.
- [ ] Before/after per-call overhead numbers measured identically both times.
- [ ] `yarn test` fully green; WORKLOG entry added.
- [ ] Reviewer APPROVED.

## Dependencies

- TASK-233, TASK-234, TASK-235

## Interfaces

- Consumes: `docs/AI_REPORT/perf-findings.json`, `docs/AI_REPORT/perf-measure.md`, executor reports of TASK-234/235.
- Produces: `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md` (final deliverable).

---

## Discussion

(chưa có comment)

---
