# TASK-007 — Phased roadmap

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the 5-phase roadmap — measurement foundation → task contract + minimal playbooks →
verification map + evidence gate → review/eval/hillclimb → autonomous run + release verification —
each phase with hypothesis, scope, smallest experiment, measurable acceptance, GO/NO-GO gate,
rollback, per-engine impact, cost estimate; all thresholds marked `proposed` + baseline method.
Fast-path, review-policy/cross-check, and routing-taxonomy work get explicit placement.

## Target Files

- `docs/pstack/c82/PHASED_ROADMAP.md` (new) — the roadmap deliverable.
- Read-only inputs: `docs/pstack/c82/GAP_ANALYSIS.md`, `docs/pstack/c82/UNIFIED_ARCH_SPEC.md`,
  `docs/pstack/c82/TASK_BACKLOG.md`, `docs/pstack/c82/EVAL_MATRIX.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; exactly 5 `### Phase` blocks in brief order | `test -f` + `grep -c '^### Phase'` = 5; phase names match the 5 brief phases | TASK-005/006 outputs on disk |
| 2 | doc-contract-edge | per-phase completeness | `grep -c 'GO/NO-GO'` ≥ 5 AND `grep -ciE 'rollback'` ≥ 5 AND `grep -ciE 'hypothesis'` ≥ 5 | doc written |
| 3 | doc-anti-pattern | no arbitrary thresholds | every numeric threshold preceded by `proposed` + a baseline method — `grep -c 'proposed'` ≥ number of numeric thresholds; spot-check no bare `%`/count target without `proposed` on same line | doc written |
| 4 | doc-contract-edge | owner work placed | `grep -ciE 'fast.?path'` ≥ 1 AND `grep -ciE 'review|cross.?check'` ≥ 1 inside phase blocks (not only intro) | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/PHASED_ROADMAP.md
grep -c '^### Phase' docs/pstack/c82/PHASED_ROADMAP.md       # = 5
grep -c 'GO/NO-GO' docs/pstack/c82/PHASED_ROADMAP.md         # >= 5
grep -ciE 'rollback' docs/pstack/c82/PHASED_ROADMAP.md       # >= 5
grep -c 'proposed' docs/pstack/c82/PHASED_ROADMAP.md         # >= 5
grep -ciE 'fast.?path' docs/pstack/c82/PHASED_ROADMAP.md     # >= 1
grep -c 'BL-' docs/pstack/c82/PHASED_ROADMAP.md              # >= 3 (phases reference backlog IDs)
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Exactly 5 phases in brief order; each carries all 8 required fields.
- [ ] Every threshold `proposed` + baseline method; phases cite `BL-` entry IDs.
- [ ] Per-engine impact + rollback stated per phase.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-005
- TASK-006

## Interfaces

- Consumes: `docs/pstack/c82/TASK_BACKLOG.md` `BL-` entry IDs; `docs/pstack/c82/EVAL_MATRIX.md`
  `## Metrics` names (used verbatim in GO/NO-GO gates); `docs/pstack/c82/GAP_ANALYSIS.md` decisions.
- Produces: `docs/pstack/c82/PHASED_ROADMAP.md` — phase IDs `P1..P5` consumed by TASK-008 report.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Phase order is fixed by the brief, but backlog IDs inside each phase are the executor's to choose
from TASK-005's dependency order — if a `BL-` entry doesn't fit any phase, flag it in Discussion
rather than forcing it.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
