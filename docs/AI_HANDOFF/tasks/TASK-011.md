# TASK-011 — Deterministic anomaly detection + projector surfacing

- Status: `ready`
- Size: `L`
- Wave: `6`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR11, §7 anomaly payload
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`analytics/anomalies.js` detects anomalies over TraceSummaries —
deterministic detectors: duration-outlier (vs cohort percentile), retry
storm, cache-miss spike, drop-rate spike, verification-failure cluster —
each emitting an `anomaly.detected` derived record with `detector`, `kind`,
`evidence_refs[]` (must resolve to real record_ids), `confidence{type:
'STATISTICAL',value}`, `cohort_key`. `support/projector.js` integrates
detected anomalies into the projection's anomalies section + manifest, and
surfaces crash report counts (readCrashReports) in SUMMARY.md.

## Target Files

- `src/core/observability/analytics/anomalies.js` — NEW: `detectAnomalies(summaries, opts?) → AnomalyRecord[]`; pure; deterministic; `MIN_COHORT` floor; detectors enumerated above.
- `src/core/observability/support/projector.js` — pull `detectAnomalies` output into the anomalies section (extend existing digest-failure convention — anomalies section shows both failed digests AND detected anomalies), include `crash_count` in SUMMARY.md + manifest coverage.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | cohort of 10 clean + 1 duration outlier trace | 1 `anomaly.detected` kind=duration-outlier; evidence_refs resolve | synthesized summaries |
| 2 | edge-clean | all-clean corpus | `[]` anomalies; renderer prints `none` | golden clean summaries |
| 3 | unit | retry-storm trace (≥3 retries same op) | detector fires kind=retry-storm | fixture summary |
| 4 | unit | cache-miss spike trace | detector fires kind=cache-miss-spike | fixture summary |
| 5 | edge-small-sample | cohort < MIN_COHORT | no outlier detector claim (honest-sample rule, mirrors summary.js percentile floor) | 2-trace cohort |
| 6 | edge-malformed | summary missing required fields | TypeError (contract violation) | hand-built bad summary |
| 7 | unit | projection contains anomaly section + crash_count | SUMMARY.md lines + manifest coverage keys | seeded segments + crashes dir |
| 8 | unit | every evidence_ref resolves to a real record_id | no dangling citation (mirror opportunities.js rule) | fixture |

## Test Files

- `tests/core/observability/anomalies.test.js` — NEW.
- `tests/core/observability/support.test.js` — extend for projection surfacing (rows 7-8 may live here).

## Verification Commands

```bash
npx vitest run tests/core/observability/anomalies.test.js tests/core/observability/support.test.js tests/core/observability/digest.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] Detectors are pure (no IO/clock/randomness) — same summaries → same anomalies.
- [ ] Unknowns stay `unknown` — no invented baselines.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`anomaly.detected` registry name), TASK-004 (`readCrashReports` for crash_count)

## Interfaces

- Consumes: `TraceSummary` shape (analytics/summary.js), `computeFingerprint` cohort key convention, `readCrashReports(root)` (TASK-004), projector's internal collect→render pipeline.
- Produces: `detectAnomalies(summaries,opts?) → AnomalyRecord[]` with `semantic_name:'anomaly.detected'`, `record_type:'derived'` — consumed by evaluator runner (TASK-014), digest/status (TASK-009), KB evidence (TASK-014).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Detector thresholds: follow existing honest-sample conventions — nearest-rank percentile with min-sample floor (summary.js:68). Do NOT invent absolute ms thresholds; outliers are cohort-relative. `anomalies` section in renderer currently lists failed digests — extend the section format additively (`- anomaly:<kind> <trace-ref>`), keep renderer output deterministic.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
