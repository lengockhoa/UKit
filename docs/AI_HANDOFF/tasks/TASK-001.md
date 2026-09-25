# TASK-001 — Negative golden cases + task_type stratification

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G5-FR04, G5-FR05; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-a/b: add negative + SIMULATED golden cases to the corpus and
make `task_type` a first-class stratification axis in cohort projection
and scorecard aggregation so mixed-task aggregates cannot hide per-task
regressions.

## Target Files

- `tests/fixtures/observability/golden/cases.json` — add ≥4
  `golden-negative-*` cases: (1) forbidden-mistake hit expected →
  `violated`; (2) missing required evidence expected → `unmet`;
  (3) expected-`unknown` case (e.g. bound unmeasurable → bounds unknown);
  (4) `fidelity.tag: 'SIMULATED'` case whose records would otherwise be
  clean — must yield `quality:'unknown'` regardless. Add `task_type`
  to every existing + new case (≥2 distinct task types, e.g.
  `code_edit`/`recall`/`repair`); register new cohorts under
  `pre_registered.cohorts`. `metric_version` stays `df-m1`.
- `src/core/observability/analytics/cohorts.js` — add `task_type` to
  the cohort key components (order appended after existing four to
  keep key format additive); source = `summary.task_type` string when
  present, else literal `UNKNOWN` — never dropped, never coerced.
  Extend returned cohort objects with `task_type` field.
- `src/core/observability/evaluation/scorecard.js` — per-case result
  gains `task_type` (from `goldenCase.task_type`, else `'unknown'`);
  scorecard `cohorts` blocks group by `task_type` first (falling back
  to case `cohort` string when `task_type` absent); aggregated
  quality/latency/token numbers computed per task_type block, never a
  bare global pool for stratified corpora.
- `tests/core/observability/evaluation.test.js` — extend only.
- `tests/core/observability/analytics.test.js` — extend only.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | negative case with forbidden-mistake record → case result `quality:'violated'`, `forbidden_mistakes.hits` names it | detected from replayed records, not fixture flag | golden-negative-forbidden |
| 2 | unit | negative case missing required evidence → `quality:'unmet'`, `evidence.missing` names it | `unmet` not `violated` | golden-negative-evidence |
| 3 | edge | SIMULATED case with otherwise-clean records → `quality:'unknown'` | fidelity gate dominates record content | golden-negative-simulated |
| 4 | unit | every corpus case carries `task_type`; `evaluateVariant` scorecard groups cohort blocks by `task_type` with per-block quality counts | mixed-task corpora stratified | updated corpus |
| 5 | edge | two task_types with opposite outcomes (one violated, one met) → each appears in its own block; no aggregate label that would pass both | Simpson's-paradox guard | paired fixture cases |
| 6 | unit | `cohortize` keys include `task_type`; summary without it → `task_type=UNKNOWN` cohort, still counted with own denominators | unknown stays visible | synthetic summaries |
| 7 | edge | existing 10 cases keep prior expected labels after `task_type` addition | no regression | existing corpus |

## Test Files

- `tests/core/observability/evaluation.test.js`
- `tests/core/observability/analytics.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/observability/evaluation.test.js tests/core/observability/analytics.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan (opportunities/optimization/rebuild green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `replayCase`, `summarizeTrace`, `percentileOf`, existing
  corpus schema (`case_id/cohort/fidelity/expect/runs`).
- Produces: `task_type` corpus field + cohort-key component; scorecard
  `cohorts` keyed by task_type (TASK-003 doc names the rule).

## Discussion

(chưa có comment)

## Executor Report

## Reviewer Verdict

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation
structurally unavailable; standing human-approved override per PLAN.md
(C52–C75 precedent). Reviewer independently re-ran Verification Commands.
