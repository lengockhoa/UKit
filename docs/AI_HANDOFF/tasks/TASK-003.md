# TASK-003 — Metric definitions + computation module (DR-01a)

<!--
Template cho mỗi task. Planner copy file này khi split PLAN.md sang task riêng.
File này BẮT BUỘC giữ structure: Goal + Test Cases + Test Files + Verification + Acceptance + Interfaces.
Mọi AI (planner / executor / reviewer) đọc và ghi vào file NÀY. Không trao đổi ngoài file.
-->

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `M`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, §8, §10
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Pre-register the DR-01 metric definitions in a spec doc and implement them as a pure,
tested module so the baseline runner (TASK-004) and later gates compute identical math.

## Target Files

- `docs/AI_HANDOFF/benchmark/metric-spec.md` (new) — pre-registered definitions:
  `external_wake_rate` formula + coverage denominator rules; quality rubric
  (satisfied/eligible + forbidden-failure list); sample size (default 9 runs, smoke 1);
  environment recording fields (sha/package/node/os/arch/fs); UNKNOWN semantics for
  absent provider data; non-inferiority floor statement (chosen before variants, per
  blueprint §5).
- `scripts/bench/decision-runtime-metrics.mjs` (new) — pure ESM module, `node:`
  builtins only, exporting exactly the §8 signatures:
  `computeExternalWakeRate({externalWakes, eligibleTransitions})`,
  `computeQualityScore({satisfied, eligible, forbiddenFailures})`,
  `summarizeRuns(durations)`.
- `tests/bench/decisionRuntimeMetrics.test.js` (new) — unit tests importing the real
  module.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>

Each entry must re-state the files changed since the last entry. If a file appears that is NOT
under `## Target Files`, the `drift:` field MUST carry a one-line reason — otherwise the guard
reports `undeclared-drift`. The newest entry (max parsed timestamp) must be within
`2 × handoff.milestoneIntervalMin` of `now`; one minute beyond → `stale-milestone`.
A respawned executor reads this section and resumes from the last green milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `computeExternalWakeRate({externalWakes:4, eligibleTransitions:10})` | returns `0.4` | direct call |
| 2 | edge (boundary) | `eligibleTransitions: 0` | returns `'UNKNOWN'` — never `0`, `NaN`, or `Infinity` | direct call |
| 3 | edge (malformed/absent-data) | provider token fields absent / non-numeric inputs | `'UNKNOWN'` — never estimated or `0` | `computeExternalWakeRate({externalWakes:'x', eligibleTransitions:10})`; `summarizeRuns([])` → `{n:0, p50:'UNKNOWN', p95:'UNKNOWN'}` |
| 4 | edge (false-completion) | `computeQualityScore({satisfied:9, eligible:10, forbiddenFailures:1})` | `{score:0.9, verdict:'fail'}` — forbidden failure fails quality even at high score | direct call |

## Test Files

- `tests/bench/decisionRuntimeMetrics.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/bench/decisionRuntimeMetrics.test.js
yarn test:release-core
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new file under `scripts/` → tests-map.json has no entry for it →
mandatory floor `yarn test:release-core` per RULES.md step 3, plus the new unit test.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first: module absent → import fails).
- [ ] Không regression ở suite liên quan (`yarn test:release-core` green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing (N/A — dev tooling).
- [ ] Module exports match SPEC §8 signatures exactly; no I/O, no deps beyond `node:` builtins.
- [ ] metric-spec.md states the non-inferiority floor and UNKNOWN semantics explicitly.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

- Consumes: `(none)`.
- Produces: `scripts/bench/decision-runtime-metrics.mjs` exports
  `computeExternalWakeRate({externalWakes:number, eligibleTransitions:number}) → number|'UNKNOWN'`,
  `computeQualityScore({satisfied:number, eligible:number, forbiddenFailures:number}) → {score:number|'UNKNOWN', verdict:'pass'|'fail'}`,
  `summarizeRuns(durations:number[]) → {n:number, p50:number|'UNKNOWN', p95:number|'UNKNOWN'}`.
  Consumed by TASK-004 (`decision-runtime-baseline.mjs` imports these).

---

## Discussion

### 2026-09-24 · planner · devin/swe-2
Metric math lives in a real module (not doc-only) so runner + tests share one
implementation — blueprint DR-01 requires "metric definitions" that later gates reuse.
UNKNOWN-as-string is deliberate: it cannot silently coerce into numeric aggregates.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
