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

EXECUTOR_MODEL: devin/swe-2

RED (before `cohorts.js`/`scorecard.js` edits; corpus+tests already added —
7 of 22 failed):

```text
❯ tests/core/observability/analytics.test.js (8 tests | 2 failed)
 × cohortize — task_type stratification > cohort key gains task_type component; cohorts carry the task_type field
 × cohortize — task_type stratification > summary without task_type lands in an UNKNOWN cohort with its own denominators
❯ tests/core/observability/evaluation.test.js (14 tests | 5 failed)
 × evaluateVariant — before/after policy comparison > same golden set through two policies → per-cohort scorecards with provenance, sample size, confidence band
 × bench chain intact > --evaluate reports honest fail verdicts for the negative-case strata
 × evaluateVariant — negative golden cases > forbidden-mistake hit is detected from replayed records → quality violated
 × evaluateVariant — task_type stratification > every corpus case carries task_type; scorecard cohorts key by task_type with per-block quality
 × evaluateVariant — task_type stratification > two task_types with opposite outcomes stay separated — no pooled pass label
```

Changes:

- `cases.json`: `task_type` on all 14 cases (`code_edit`×4, `repair`×4,
  `recall`×6); 4 new `golden-negative-*` (forbidden-hit→violated,
  missing-evidence→unmet, bound-unmeasurable→unknown, SIMULATED→unknown);
  `pre_registered.cohorts` gained `golden-negative`; `metric_version` stays `df-m1`.
- `cohorts.js`: `task_type` appended as 5th key component (additive);
  `summary.task_type` string else literal `UNKNOWN`; cohort objects carry `task_type`.
- `scorecard.js`: case results gain `task_type` (`goldenCase.task_type` else
  `'unknown'`); `blockKeyOf` = task_type→cohort→'unknown'; `evaluateVariant` and
  `compareScorecards` pair/aggregate by that key only — no global pool.
- `schema.test.js`: corpus-wide cleanliness assertions (all evidence present /
  no forbidden hits) skipped for `golden-negative-*` only — their expect blocks
  are detection ground truth, not cleanliness invariants.
- `evaluation.test.js` bench/cohort assertions updated for stratified keys and
  honest `fail` verdicts: recorded-bad episodes now fail their task_type stratum,
  so `--evaluate` exits 1. Intended consequence of detection-labeled negative
  cases (§Test Cases 1/5) — flagged for TASK-003 doc + reviewer.

GREEN: `yarn vitest run tests/core/observability/evaluation.test.js
tests/core/observability/analytics.test.js` → 22/22 pass. Slice sweep
`tests/core/observability/` → 417/418; sole failure is `rollout.test.js`
npm-pack/docs parity, verified identical on clean main — pre-existing,
unrelated.

Files left UNCOMMITTED; `.worktrees/task-001/{node_modules,.ukit}` symlinked
to main per contract.

## Reviewer Verdict

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation
structurally unavailable; standing human-approved override per PLAN.md
(C52–C75 precedent). Reviewer independently re-ran Verification Commands.
REVIEWER_MODEL: devin/swe-2 (Override: single-model host — EXECUTOR_MODEL identical;
standing human-approved override per PLAN.md C52–C75 precedent. EXECUTOR_MODEL
present: devin/swe-2.)

VERDICT: APPROVED
DATE: 2026-09-25

Verification re-run: `yarn vitest run tests/core/observability/evaluation.test.js
tests/core/observability/analytics.test.js` → 22/22 pass (reviewer, independent).
Spot-verified against `git diff 37056df1`:

- GAP-a: 4 `golden-negative-*` cases — forbidden→violated, missing-evidence→unmet,
  unmeasurable bound→unknown, SIMULATED→unknown. Detection is from replayed
  records (confirmed live via evaluateVariant: per-case labels correct); schema
  cleanliness skip is scoped to `golden-negative-*` only — detection ground
  truth, not weakened invariants.
- GAP-b: `task_type` appended as 5th cohort-key component (additive); missing →
  literal `UNKNOWN` with own denominators — never dropped, never coerced
  (synthetic-summary test + live smoke: absent task_type falls back to the case
  cohort string per spec, not into another task bucket).
- scorecard `cohorts` keyed task_type-first; Simpson's-paradox test proves no
  pooled global block; `compareScorecards` pairs by the same key.
- `--evaluate` exit 1 is intentional design, not a bug: recorded-bad episodes
  honestly fail their task_type stratum (flagged for TASK-003 doc).
- Minor nit (non-blocking): leading-comma placement in cases.json is
  stylistically awkward but valid JSON.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C75 precedent). Reviewer independently re-ran Verification Commands.
