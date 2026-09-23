# TASK-002 — M05.1' close-out: record program-gate verdict + sync stale pstack tracking docs

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the v3 program gate: re-run the ceremony harness fresh, record the
measured delta + keep-deferred verdict in `docs/pstack/STATUS.md`, correct the
stale Program Board / Next Action, and stamp status/superseded banners on the
pstack planning docs that re-generated this cycle's already-shipped goal.

## Target Files

- `docs/pstack/STATUS.md` — Program Board v3-core rows → `Implemented`/`Evaluated`; Next Action replaced by the recorded verdict citing fresh harness numbers.
- `docs/pstack/V3_RESHAPE.md` — §4 milestone list gains per-milestone status (shipped C47, shadow-rolled C48, limits fragment + verdict C49).
- `docs/pstack/{ROADMAP,TASK_BREAKDOWN,IMPLEMENTATION_MAP,DEPENDENCY_GRAPH}.md` — one identical banner line at the top of each: superseded by V3_RESHAPE (2026-09-23), kept as design reference, milestone status lives in STATUS.md.

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | measurement (happy) | `node scripts/bench/v3-ceremony.mjs` fresh run | exit 0; stdout JSON contains per-case metrics + summary delta (`fastPathOn` vs `fastPathOff` totals) | repo as-is |
| 2 | edge (docs guard) | `tests/consistency/templatePathStaleness.test.js` after edits | PASS — no `templates/` token introduced in live docs | edited docs |
| 3 | edge (harness regression) | `tests/benchmarks/v3Ceremony.test.js` | PASS — harness still self-checks | repo as-is |
| 4 | content assertion | STATUS.md Program Board + Next Action | board no longer says "Next: implement the v3 specs"; verdict cites fresh numbers + keep-deferred decision | post-edit STATUS.md |

Docs task — no new test file is warranted (content is verified by the existing
staleness guard + harness test + reviewer diff read). Cases 1–4 are the
verification surface.

## Test Files

- (none new) — verification rides `tests/consistency/templatePathStaleness.test.js` and `tests/benchmarks/v3Ceremony.test.js` (both existing).

## Verification Commands

```bash
node scripts/bench/v3-ceremony.mjs
yarn test tests/benchmarks/v3Ceremony.test.js tests/consistency/templatePathStaleness.test.js
yarn test:release-core
```

Test-selection note: docs targets have no tests-map coverage and no path
convention → mandatory non-empty floor `yarn test:release-core` per RULES.md.
Lint/typecheck: none exists in `package.json` scripts.

## Acceptance Criteria

- [ ] Fresh harness output captured; summary delta numbers quoted verbatim in STATUS.md.
- [ ] STATUS.md Program Board marks v3 core milestones complete; Next Action states the keep-deferred verdict (M04.1/M04.2/M05.2-remainder/M06 stay deferred; no canary promotion on this delta).
- [ ] V3_RESHAPE.md §4 shows per-milestone status.
- [ ] One-line superseded banner present at top of ROADMAP.md, TASK_BREAKDOWN.md, IMPLEMENTATION_MAP.md, DEPENDENCY_GRAPH.md.
- [ ] `templatePathStaleness.test.js` green (no `templates/` tokens added).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 — STATUS.md must record the final v3-core state including the
  `limits=` fragment; recording "complete" before it lands would be wrong.

## Interfaces

- Consumes: TASK-001's landed `limits=` segment (referenced in STATUS/V3_RESHAPE status text); `scripts/bench/v3-ceremony.mjs` stdout JSON `{ cases: [...], summary: { fastPathOff, fastPathOn } }`.
- Produces: `(none)` — docs only; no code interface.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Verdict wording is fixed by SPEC FR-005: delta real but modest → deferred items
stay deferred, no canary promotion justified. → @executor: cite the FRESH run's
numbers, not the C47 WORKLOG line (`suppressed=12` was the C47 figure — re-measure).
Banner text must spell `template_project/` if it mentions paths — the staleness
guard fails on `templates/` tokens in live docs.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
