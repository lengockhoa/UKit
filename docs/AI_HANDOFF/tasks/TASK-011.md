# TASK-011 — M06.1 deliberation experiments: Arena, Swarm, smart judge (disabled-by-default)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M06 isolation)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-021, FR-023; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement the read-only deliberation experiment module — Arena (2–3 independent candidates + evidence-rubric judge), Swarm (≥3 independent read-only lanes), smart judge — behind `experiments.deliberation.enabled` (default false), with activation predicates and a net-gain scorecard. Not wired into route-task; evaluated by fixtures.

## Target Files

- `src/core/experiments/deliberation.js` (new) — `evaluateArenaActivation`, `runArena`, `evaluateSwarmActivation`, `smartJudge`, `emitExperimentScorecard`; judge cannot waive security/completion; majority-only verdict rejected.

## Progress

<!-- milestone entries appended by executor -->
- 2026-09-24T00:50:10 · milestone: red — experimentsDeliberation tests · last-green: none · files: tests/core/experimentsDeliberation.test.js · drift: none
- 2026-09-24T00:51:30 · milestone: green — deliberation module · last-green: yarn test tests/core/experimentsDeliberation.test.js (6/6 pass) · files: src/core/experiments/deliberation.js, tests/core/experimentsDeliberation.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | route with 2 materially different viable architectures + budget | `evaluateArenaActivation` → activate; `runArena` returns judge synthesis citing evidence | arena fixture |
| 2 | unit (happy) | 3 independent investigation lanes | `evaluateSwarmActivation` → activate, read-only lanes | swarm fixture |
| 3 | edge (suppression) | established precedent / reversible / cosmetic-only alternatives | Arena suppressed | precedent fixture |
| 4 | edge (judge-floor) | judge asked to waive a security/completion constraint | refused — hard constraints not waivable; majority-only verdict rejected | adversarial fixture |
| 5 | edge (disabled) | `experiments.deliberation.enabled=false` | zero calls, zero prompt content, activation predicates return suppress | disabled config |
| 6 | edge (verdict) | scorecard on a neutral/negative result | `verdict:'neutral'|'negative'` → stays disabled, no promotion | scorecard fixture |

## Test Files

- `tests/core/experimentsDeliberation.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/experimentsDeliberation.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Disabled → zero calls/content; activation only on demonstrated consequential alternatives/independent lanes.
- [ ] Judge cites evidence, cannot override hard constraints; net-gain verdict required for promotion.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `experiments.deliberation` config)

## Interfaces

- Consumes: `config.experiments.deliberation` (TASK-001); route shape from `src/index/taskRouting.js` (read-only).
- Produces: `evaluateArenaActivation(route)→{activate,reasons}`, `runArena({candidates,rubric,judge})→{selected,rejected,uncertainty,requiredValidation}`, `evaluateSwarmActivation(route)→{activate,lanes}`, `smartJudge({findings,rubric})→verdict`, `emitExperimentScorecard(record)`.

---

## Discussion

(chưa có comment)

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:W2T011 (feature-implementer)
SUMMARY: Implemented `src/core/experiments/deliberation.js` — `evaluateArenaActivation`, `runArena`, `evaluateSwarmActivation`, `smartJudge`, `emitExperimentScorecard` — all gated behind `experiments.deliberation.enabled` (default false, absent config = disabled). Judge findings are frozen (read-only); verdicts waiving hard constraints, selecting a violator, or lacking evidence citations (majority-only) are rejected. Scorecard gates promotion on `net-gain` + maintainer review.
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 cases covered in `tests/core/experimentsDeliberation.test.js`.
FILES_CHANGED:
  - src/core/experiments/deliberation.js: new module (arena/swarm activation predicates, runArena with frozen findings + verdict post-checks, smartJudge deterministic rubric scorer, emitExperimentScorecard)
  - tests/core/experimentsDeliberation.test.js: new suite, 6 tests
TESTS_ADDED:
  - tests/core/experimentsDeliberation.test.js: arena activation+runArena happy; swarm ≥3 lanes; suppression (precedent/reversible/cosmetic); judge floor (waive/violator/majority-only/mutating judge); disabled→zero calls/content; scorecard neutral/negative/net-gain
RED_OUTPUT: |
  FAIL  tests/core/experimentsDeliberation.test.js [ tests/core/experimentsDeliberation.test.js ]
  Error: Failed to load url ../../src/core/experiments/deliberation.js (resolved id: ../../src/core/experiments/deliberation.js) in tests/core/experimentsDeliberation.test.js. Does the file exist?
   ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
  Test Files  1 failed (1)
       Tests  no tests
VERIFICATION:
  command: yarn test tests/core/experimentsDeliberation.test.js
  result: 6 pass / 0 fail / exit 0
  output_excerpt: |
    RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-011
    ✓ tests/core/experimentsDeliberation.test.js (6 tests) 4ms
    Test Files  1 passed (1)
         Tests  6 passed (6)
ISSUES: none — one fixture-score correction during GREEN (event-sourced needed higher weighted score to win); module logic unchanged.
HANDOFF_TO_REVIEWER: yes — file-based handoff per run procedure.
NEXT: ready for review
Status: PASS

---
