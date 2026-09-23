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

---
