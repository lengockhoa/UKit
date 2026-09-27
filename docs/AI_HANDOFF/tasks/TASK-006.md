# TASK-006 — Eval matrix + routing/behavior fixtures

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-011, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Design the eval harness and the fixture corpus inside one file (they share the routing table):
`EVAL_MATRIX.md` — `## Case Corpus` with ≥15 cases covering all work-group classes,
baseline-vs-proposed comparison on the same fixture, metric definitions, measured failure modes
(unnecessary escalation, unnecessary review loops, escaped defects, false blocks, review cost vs
caught defects, simple-ops handoff overhead), anti-test-soi rules, blind arm assignment — and a
`## Fixture Corpus` section holding the prompt→route→steps→evidence→outcome matrix incl.
confusable pairs + cross-check cases + the 2 worked sequences.

## Target Files

- `docs/pstack/c82/EVAL_MATRIX.md` (new) — eval design + `## Fixture Corpus` section in one file.
- Read-only inputs: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md`,
  `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md`, `docs/pstack/c82/GAP_ANALYSIS.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Case Corpus` + `## Metrics` + `## Failure Modes` + `## Arm Assignment` + `## Fixture Corpus` + `## Worked Sequences` sections | `test -f` + `grep -q` ×6 pass | TASK-004/010 outputs on disk |
| 2 | doc-contract-edge | ≥15 eval cases, all work groups covered | `grep -c '^| *E-'` ≥ 15 AND `grep -qiE` each of: `small.risky`, `ambiguous`, `no-code`, `unreproducible`, `flaky`, `missing hook`, `interrupt`, `concurrent`, `missing outcome`, plus ≥1 case naming each of the 15 work groups | doc written |
| 3 | doc-anti-pattern | required failure modes + metrics | `grep -qiE 'unnecessary escalation'` AND `escaped.defect` AND `unnecessary.review` AND `handoff overhead\|unnecessary.ceremony` all hit; metrics list includes `correct completion` + `done-claims lacking evidence` + `route-outcome join` | doc written |
| 4 | doc-contract-edge | rigor specifics + fixtures | `grep -qiE 'root cause'` AND `failing.before\|regression` hit inside bug-fix case rows; `## Fixture Corpus` contains ≥2 `confusable` rows and ≥1 `cross-check` case; both worked sequences present (`danh sách có tìm kiếm`, `nút Save`) each step annotated with a real engine event/caller or `new adapter` | doc written |
| 5 | doc-anti-pattern | no implementation-mirroring tests | `grep -qiE 'implementation.mirror\|not internal'` hit; blind/randomized arm assignment addressed | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/EVAL_MATRIX.md && for s in '## Case Corpus' '## Metrics' '## Failure Modes' '## Arm Assignment' '## Fixture Corpus' '## Worked Sequences'; do grep -q "$s" docs/pstack/c82/EVAL_MATRIX.md || echo "MISSING: $s"; done
grep -c '^| *E-' docs/pstack/c82/EVAL_MATRIX.md                                     # >= 15
for c in 'small' 'ambiguous' 'no-code' 'unreproducible' 'flaky' 'missing hook' 'interrupt' 'concurrent' 'missing outcome'; do grep -qi "$c" docs/pstack/c82/EVAL_MATRIX.md || echo "MISSING CASE: $c"; done
grep -qiE 'unnecessary escalation' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'escaped.defect' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'unnecessary.review' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'handoff overhead|unnecessary.ceremony' docs/pstack/c82/EVAL_MATRIX.md
grep -qiE 'root cause' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'blind|random' docs/pstack/c82/EVAL_MATRIX.md && grep -c 'confusable' docs/pstack/c82/EVAL_MATRIX.md && grep -q 'danh sách' docs/pstack/c82/EVAL_MATRIX.md && grep -qi 'nút Save' docs/pstack/c82/EVAL_MATRIX.md
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] ≥15 eval cases; all 15 work groups covered; baseline-vs-proposed runs on the same fixture;
      fast-path cases measure usable-feature rate, time-to-done, unnecessary-question count, cost,
      verification evidence.
- [ ] Review-policy + cross-check failure modes measurable (cost vs caught defects, escaped-defect
      rate, unnecessary-review rate).
- [ ] Simple-ops cases assert NO handoff overhead; bug-fix cases assert root cause + regression
      proof even on fast path.
- [ ] No implementation-mirroring tests — cases assert user-visible outcomes; blind arm assignment
      (or honest infeasibility note + randomized assignment + fixed rubric) present.
- [ ] `## Fixture Corpus`: every work group has ≥1 fixture row; confusable pairs + cross-check
      triggers included; both worked sequences annotate real engine events/callers or mark
      `new adapter`.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004
- TASK-010

## Interfaces

- Consumes: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` state machine, review-policy
  actions, cross-check matrix, routing-taxonomy triggers, routing decision table, verification
  map; `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` playbook IDs + step lists;
  `docs/pstack/c82/GAP_ANALYSIS.md` decisions.
- Produces: `docs/pstack/c82/EVAL_MATRIX.md` `## Metrics` table (metric name + definition +
  measurement point) — consumed by TASK-007 (GO/NO-GO gates reuse metric names) and TASK-008;
  `## Fixture Corpus` — consumed by TASK-008 and future executor cycles implementing the catalog.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
"Anti-test-soi" = rules preventing the eval from gaming itself: no evaluating on the tuning set,
frozen case corpus before arms run, no cherry-picking successful replays. Blind arm assignment is
preferred; if engine constraints make true blinding impossible, state that and use randomized
assignment + fixed rubric. Round-2: fixtures folded into this file as `## Fixture Corpus` (SPEC
§14) — the fixture matrix's `expected route` column must match TASK-004's routing decision table
verbatim; the two worked sequences are the brief's exact prompts — keep the Vietnamese text so
the fixtures stay copy-paste runnable.
