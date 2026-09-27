# TASK-006 — Eval / test-matrix design

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Design the eval harness: case corpus (9 required classes + fast-path/review cases), baseline-vs-
proposed comparison, metric definitions, measured failure modes (incl. unnecessary escalation,
unnecessary review loops, escaped defects, false blocks, simple-ops handoff overhead), anti-test-soi
rules, and blind arm assignment where feasible.

## Target Files

- `docs/pstack/c82/EVAL_MATRIX.md` (new) — the eval design deliverable.
- Read-only inputs: `docs/pstack/c82/UNIFIED_ARCH_SPEC.md`, `docs/pstack/c82/GAP_ANALYSIS.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Case Corpus` + `## Metrics` + `## Failure Modes` + `## Arm Assignment` sections | `test -f` + 4×`grep -q` pass | TASK-004 output on disk |
| 2 | doc-contract-edge | all 9 case classes present | `grep -qiE` each of: `small.risky`, `ambiguous`, `no-code`, `unreproducible`, `flaky`, `missing hook`, `interrupt`, `concurrent`, `missing outcome` — all hit | doc written |
| 3 | doc-anti-pattern | required failure modes + metrics | `grep -qiE 'unnecessary escalation'` AND `escaped.defect` AND `unnecessary.review` AND `handoff overhead|unnecessary.ceremony` all hit; metrics list includes `correct completion` + `done-claims lacking evidence` + `route-outcome join` | doc written |
| 4 | doc-contract-edge | rigor specifics | `grep -qiE 'root cause'` AND `failing.before|regression` hit inside bug-fix case rows; blind/randomized arm assignment addressed | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/EVAL_MATRIX.md && for s in '## Case Corpus' '## Metrics' '## Failure Modes' '## Arm Assignment'; do grep -q "$s" docs/pstack/c82/EVAL_MATRIX.md || echo "MISSING: $s"; done
for c in 'small' 'ambiguous' 'no-code' 'unreproducible' 'flaky' 'missing hook' 'interrupt' 'concurrent' 'missing outcome'; do grep -qi "$c" docs/pstack/c82/EVAL_MATRIX.md || echo "MISSING CASE: $c"; done
grep -qiE 'unnecessary escalation' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'escaped.defect' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'unnecessary.review' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'handoff overhead|unnecessary.ceremony' docs/pstack/c82/EVAL_MATRIX.md
grep -qiE 'root cause' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'blind|random' docs/pstack/c82/EVAL_MATRIX.md
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] All 9 required case classes covered; fast-path cases measure usable-feature rate,
      time-to-done, unnecessary-question count, cost, verification evidence.
- [ ] Review-policy + cross-check failure modes measurable (cost vs caught defects, escaped-defect
      rate, unnecessary-review rate).
- [ ] Simple-ops cases assert NO handoff overhead; bug-fix cases assert root cause + regression
      proof even on fast path.
- [ ] Anti-test-soi rules + blind arm assignment (or honest infeasibility note) present.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004

## Interfaces

- Consumes: `docs/pstack/c82/UNIFIED_ARCH_SPEC.md` state machine, review-policy actions, cross-check
  matrix, routing-taxonomy triggers; `docs/pstack/c82/GAP_ANALYSIS.md` decisions.
- Produces: `docs/pstack/c82/EVAL_MATRIX.md` `## Metrics` table (metric name + definition +
  measurement point) — consumed by TASK-007 (GO/NO-GO gates reuse metric names) and TASK-008.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
"Anti-test-soi" = rules preventing the eval from gaming itself: no evaluating on the tuning set,
frozen case corpus before arms run, no cherry-picking successful replays. Blind arm assignment is
preferred; if engine constraints make true blinding impossible, state that and use randomized
assignment + fixed rubric.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
