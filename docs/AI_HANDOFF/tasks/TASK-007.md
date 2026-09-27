# TASK-007 — Playbook roadmap (6 phases)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the 6-phase playbook roadmap in owner-brief order — (1) join fix (route↔outcome);
(2) vertical slice: small-feature + bug-fix + investigation on all 3 engines; (3) verification
map + evidence gate + review policy; (4) expansion: refactor/feature-implementation/performance/
session-pickup; (5) eval/hillclimb/architecture-decision/prototype/migration; (6) autonomous-run
+ release — each phase with hypothesis, baseline, smallest slice, GO/NO-GO gate, metrics, cost,
per-engine parity, rollback, removal-if-no-value criterion; all thresholds `proposed` + baseline
method; per-playbook-batch release gate defined.

## Target Files

- `docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md` (new) — the roadmap deliverable.
- Read-only inputs: `docs/pstack/c82/GAP_ANALYSIS.md`,
  `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md`, `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md`,
  `docs/pstack/c82/EVAL_MATRIX.md`, `docs/pstack/c82/INTEGRATION_MATRIX.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; exactly 6 `### Phase` blocks in brief order | `test -f` + `grep -c '^### Phase'` = 6; phase names match the 6 brief phases | TASK-005/006/011 outputs on disk |
| 2 | doc-contract-edge | per-phase completeness | `grep -c 'GO/NO-GO'` ≥ 6 AND `grep -ciE 'rollback'` ≥ 6 AND `grep -ciE 'hypothesis'` ≥ 6 AND `grep -ciE 'removal-if-no-value'` ≥ 6 | doc written |
| 3 | doc-anti-pattern | no arbitrary thresholds | every numeric threshold preceded by `proposed` + a baseline method — `grep -c 'proposed'` ≥ number of numeric thresholds; spot-check no bare `%`/count target without `proposed` on same line | doc written |
| 4 | doc-contract-edge | owner work + release gate placed | `grep -ciE 'fast.?path'` ≥ 1 AND `grep -ciE 'review|cross.?check'` ≥ 1 inside phase blocks (not only intro); `grep -qiE 'release gate|install tree'` hit defining the per-batch gate | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md && grep -c '^### Phase' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md   # = 6
grep -c 'GO/NO-GO' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md         # >= 6
grep -ciE 'rollback' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md       # >= 6
grep -ciE 'removal-if-no-value' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md && grep -c 'proposed' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md  # >= 6 each
grep -ciE 'fast.?path' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md && grep -qiE 'release gate|install tree' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md && grep -c 'BL-' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md  # >= 3 backlog refs
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Exactly 6 phases in brief order; each carries all 9 required fields (hypothesis, baseline,
      smallest slice, GO/NO-GO, metrics, cost, per-engine parity, rollback, removal-if-no-value).
- [ ] Per-playbook-batch release gate defined once and referenced: real install tree → natural
      prompt per engine → observe route/steps/output/evidence → re-run post-update for mirror drift.
- [ ] Every threshold `proposed` + baseline method; phases cite `BL-` entry IDs.
- [ ] Per-engine impact + rollback stated per phase; cost column reflects the economics mandate
      (what each phase buys per unit of latency/token spend).
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-005
- TASK-006
- TASK-011

## Interfaces

- Consumes: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` `BL-` entry IDs; `docs/pstack/c82/EVAL_MATRIX.md`
  `## Metrics` names (used verbatim in GO/NO-GO gates); `docs/pstack/c82/GAP_ANALYSIS.md` +
  `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` decisions; `docs/pstack/c82/INTEGRATION_MATRIX.md`
  status cells (phases move cells from `SOURCE ONLY`/`CONFIG ONLY` toward `PROVEN LIVE`).
- Produces: `docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md` — phase IDs `P1..P6` consumed by TASK-008 report.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Phase order is fixed by the brief, but backlog IDs inside each phase are the executor's to choose
from TASK-005's dependency order — if a `BL-` entry doesn't fit any phase, flag it in Discussion
rather than forcing it. Round-2: 5→6 phases per owner brief §9; removal-if-no-value is now a
mandatory per-phase field — a mechanism that cannot show value at its GO/NO-GO gate is deleted,
not deferred.
