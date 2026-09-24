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
- 2026-09-24T22:13+07:00 · milestone: green-metrics-module · last-green: tests/bench/decisionRuntimeMetrics.test.js 11/11 · files: docs/AI_HANDOFF/benchmark/metric-spec.md, scripts/bench/decision-runtime-metrics.mjs, tests/bench/decisionRuntimeMetrics.test.js · drift: none
- 2026-09-24T22:27+07:00 · milestone: env-parity-verify · last-green: tests/bench/decisionRuntimeMetrics.test.js 11/11; worktree env repaired (node_modules/.claude/.ukit/.cache mirrors) so release-core failures match main baseline · files: docs/AI_HANDOFF/benchmark/metric-spec.md, scripts/bench/decision-runtime-metrics.mjs, tests/bench/decisionRuntimeMetrics.test.js · drift: none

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
## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: C56Exec003 (feature-implementer)
- RED_OUTPUT: `FAIL tests/bench/decisionRuntimeMetrics.test.js — Error: Failed to load url ../../scripts/bench/decision-runtime-metrics.mjs ... Does the file exist?` (module absent → import fails, as required)
- Status: DONE
- SUMMARY: Pre-registered DR-01a metric definitions in `docs/AI_HANDOFF/benchmark/metric-spec.md` (formula + coverage denominator rules, quality rubric + forbidden-failure list, 9-run/1-smoke sample size, env fields, UNKNOWN semantics, non-inferiority floor chosen before variants) and implemented them as the pure ESM module `scripts/bench/decision-runtime-metrics.mjs` (zero imports, `node:` builtins only) exporting exactly the SPEC §8 signatures.
- TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases covered plus boundary/robustness extras (11 tests total).
- FILES_CHANGED:
  - `docs/AI_HANDOFF/benchmark/metric-spec.md`: new — pre-registered metric definitions.
  - `scripts/bench/decision-runtime-metrics.mjs`: new — pure metric module (`computeExternalWakeRate`, `computeQualityScore`, `summarizeRuns`, `UNKNOWN` const).
  - `tests/bench/decisionRuntimeMetrics.test.js`: new — 11 unit tests importing the real module.
- TESTS_ADDED:
  - `tests/bench/decisionRuntimeMetrics.test.js`: computeExternalWakeRate (4), computeQualityScore (4), summarizeRuns (3).
- VERIFICATION:
  command: yarn vitest run tests/bench/decisionRuntimeMetrics.test.js
  result: 11 pass / 0 fail
  output_excerpt: |
    ✓ tests/bench/decisionRuntimeMetrics.test.js (11 tests) 2ms
    Test Files  1 passed (1)
    Tests  11 passed (11)
  command: yarn test:release-core
  result: 6 fail / 4413 pass (293 files) — all 6 failures verified IDENTICAL on main baseline (pre-existing repo drift, none caused by this change): docContracts×2 (docs/STATUS.md 155>150 budget), docRegistry×1 (same budget), scriptsToolchain×1 (memory-baseline.mjs spawn sites), packageVersion×1, rollout×1.
  output_excerpt: |
    Test Files  5 failed | 288 passed (293)
    Tests  6 failed | 4413 passed (4419)
  command: git diff --check
  result: clean (exit 0, no output)
- ISSUES: Worktree initially lacked untracked env state (node_modules, .claude mirror, .ukit/storage, .cache/index, root CLAUDE.md/AGENTS.md, docs/WORKLOG_ARCHIVE.md) causing ~40 phantom suite failures; repaired by copying main's state + `docs:render` (byte-identical render, zero tracked drift). Remaining 6 failures are pre-existing on main — `git status` shows no modifications under src/, template_project/, bin/, manifests/, package.json.
- HANDOFF_TO_REVIEWER: yes — STATUS DONE, all task Test Cases pass, release-core failures are baseline-identical.
- NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
MODEL_TIER_GUARD: same-model as executor — standing human-approved override on record (PLAN.md §Model-Tier Guard Override, C52–C56); proceeded with independent re-verification.
VERIFICATION_RERUN:
  command: yarn vitest run tests/bench/decisionRuntimeMetrics.test.js
  result: 11 pass / 0 fail
  command: yarn test:release-core
  result: 10 fail / 4432 pass (297 files) — all failures are baseline/sibling drift, none attributable to this diff: docContracts+docRegistry (docs/STATUS.md 155>150 budget, pre-existing), contextDocsParity+instructionRender (CLAUDE.md/AGENTS.md render drift), scriptsToolchain (spawn-site audit: memory-baseline.mjs pre-existing + decision-runtime-baseline.mjs from TASK-004), packageVersion, rollout. TASK-003 adds 3 new files, modifies zero existing files.
  command: git diff --check ce5d1794
  result: clean (exit 0)
TEST_PLAN_COVERAGE: all-followed — 4 required cases present (happy 0.4; eligible=0→UNKNOWN; malformed/absent→UNKNOWN incl. summarizeRuns([]); forbidden-failure fail at 0.9) plus 7 robustness extras. RED_OUTPUT is real (module-absent import failure).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: scripts/bench/decision-runtime-metrics.mjs:44 — absent/invalid `forbiddenFailures` defaults to 0, so `{satisfied:10, eligible:10}` (field omitted) yields verdict 'pass'. Module elsewhere fails closed; consider UNKNOWN→fail for consistency. SPEC §8 does not mandate this, so non-blocking.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Exports match SPEC §8 signatures exactly; zero imports, pure math; nearest-rank percentile convention verified identical to memory-baseline.mjs:106-108. Executor's "6 failures identical to main" is stale — suite now shows 10 as sibling tasks landed; TASK-004's decision-runtime-baseline.mjs adds a new spawn-site violation its reviewer should check.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C56 precedent). Reviewer independently re-ran Verification Commands.
