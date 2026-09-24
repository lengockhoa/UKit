# TASK-012 — Fingerprints, anomalies and opportunity ranking

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W4)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR09, DF-FR12; §7; §12
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Compute versioned deterministic structural/failure fingerprints and cohort anomalies, then rank optimization *candidates* with real denominators and evidence refs — a hypothesis backlog, never an auto-policy directive.

## Target Files

- `src/core/observability/analytics/fingerprints.js` (new) — deterministic structural fingerprint (duplicate/retry/cache-miss patterns) from summaries
- `src/core/observability/analytics/opportunities.js` (new) — `detectOpportunities(summaries): Opportunity[]`
- `tests/core/observability/opportunities.test.js` (new)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | stable fingerprint on repeated pattern | corpus trace repeated N times with unchanged retry pattern → identical fingerprint hash each run; carries count, cohorts, representative trace refs, `metric_version` | corpus + synthetic repeats |
| 2 | unit | opportunity ranks by critical-path impact | expensive-but-noncritical parallel span vs cheaper critical-path span → opportunity list prioritizes the critical-path item (measured impact, not largest standalone duration) | synthetic summaries |
| 3 | edge | small cohort / sampled data | cohort below minimum-n or `telemetry_complete: false` → anomaly flagged `inconclusive`/coverage-limited; NO improvement claim fields populated; not ranked above conclusive items | sampled fixtures |
| 4 | edge | model/version change confound | cohort with mixed `model` versions → stratified comparison only; cross-version aggregate produces explicit `confounded: true` flag (Simpson's paradox guard); non-referenced context never reported as proven waste | mixed fixtures |
| 5 | unit | evidence refs resolvable | every opportunity's evidence refs point at real segment/record IDs from input summaries; dangling ref → detectOpportunities throws TypeError (contract) | synthetic |

## Test Files

- `tests/core/observability/opportunities.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/opportunities.test.js tests/core/observability/analytics.test.js
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] Fingerprints deterministic across runs (same input ⇒ same hash); versioned via `metric_version`.
- [ ] Opportunity carries: frequency, affected cohorts, estimated savings WITH method field, quality risk, coverage, evidence refs.
- [ ] Existing `src/diagnostics` failure patterns left untouched (reuse semantics only where identical).
- [ ] Tests PASS after RED.

## Dependencies

- TASK-008 (`summarizeTrace`/`rebuildIndex`/`TraceSummary`), TASK-010 (adapter records feeding summaries)

## Interfaces

- Consumes: `TraceSummary[]` (TASK-008 shape); adapter-emitted records (TASK-010)
- Produces: `detectOpportunities(summaries): Opportunity[]` (TASK-013 experiment KB input, TASK-014 pre-registration), `computeFingerprint(summary): { hash, kind, count }` — `Opportunity = { id, fingerprint, frequency, cohorts[], estimated_savings: { value, method }, quality_risk, coverage, evidence_refs[], status: 'hypothesis'|'inconclusive' }`.

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: output is a hypothesis backlog — no code path may consume it to auto-modify router/memory/config. TASK-013 is the only consumer and it persists records for human review.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
