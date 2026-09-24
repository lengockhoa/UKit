# TASK-012 — Fingerprints, anomalies and opportunity ranking

- Status: `approved_minor`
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

- 2026-09-24T18:02:40+07:00 · milestone: fingerprints+opportunities GREEN · last-green: vitest opportunities.test.js + analytics.test.js 11/11 pass · files: src/core/observability/analytics/fingerprints.js, src/core/observability/analytics/opportunities.js, tests/core/observability/opportunities.test.js · drift: none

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec012-2
SUMMARY: Implemented computeFingerprint (deterministic structural fingerprint, sha256 over span descriptors + signal counts, model-operation normalized as cohort axis) and detectOpportunities (fingerprint clustering, cohort stratification, critical-path-attributed savings, confounded/inconclusive guards, evidence-ref contract).
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented as written
FILES_CHANGED:
  - src/core/observability/analytics/fingerprints.js: new — computeFingerprint(summary) → { hash, kind, count, metric_version }; kinds dropped>failure>retry>cache-miss>clean; hash excludes IDs/durations/timestamps
  - src/core/observability/analytics/opportunities.js: new — detectOpportunities(summaries) → Opportunity[]; MIN_COHORT_TRACES=3; savings = critical-path ms of pattern spans (dominant non-root span for clean/cache-miss/dropped); confounded on mixed cohorts; inconclusive on small-n or sampled; TypeError on dangling evidence refs
  - tests/core/observability/opportunities.test.js: new — 5 tests covering all task test cases
TESTS_ADDED:
  - tests/core/observability/opportunities.test.js: stable fingerprint on repeated pattern; ranks by critical-path impact; small cohort/sampled → inconclusive; mixed model versions → confounded; evidence refs resolvable / dangling → TypeError
RED_OUTPUT: |
  FAIL tests/core/observability/opportunities.test.js
  Error: Failed to load url ../../../src/core/observability/analytics/fingerprints.js
  (resolved id: ../../../src/core/observability/analytics/fingerprints.js) ... Does the file exist?
  Test Files  1 failed (1) — module did not exist (expected RED)
VERIFICATION:
  command: vitest run tests/core/observability/opportunities.test.js tests/core/observability/analytics.test.js (inside worktree, node_modules symlinked to repo root — worktrees carry no install)
  result: 11 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/opportunities.test.js (5 tests) 12ms
    ✓ tests/core/observability/analytics.test.js (6 tests) 27ms
    Test Files  2 passed (2)
    Tests  11 passed (11)
ISSUES: none — src/diagnostics/failurePatterns.js untouched (different input domain: exec-ledger receipts vs TraceSummary; semantics reused only where identical: deterministic normalization, evidence-only output)
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```

Design decisions recorded (spec ambiguity resolved):
- Cohort axis = model-span `operation` + `metric_version` (TraceSummary carries no dedicated model field; adapters emit model identity via operation). Model-span operation is normalized to `<model>` inside the fingerprint so mixed-version traces cluster together and surface `confounded: true` rather than splitting silently.
- Savings attribution: only pattern spans ON the causal critical path count; for non-span-attributable kinds the candidate is the dominant non-root span (root duration is the trace denominator, never claimed as waste).
- Inconclusive clusters populate no improvement claim (`estimated_savings.value: null`, method `none — insufficient coverage`) at both top level and per-cohort, and always sort below conclusive items.

---

## Reviewer Verdict

```
VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (executor model unverified — human confirm; reviewer==executor unavoidable, PLAN.md Model-Tier Guard Override applies)
VERIFICATION_RERUN: yarn vitest run tests/core/observability/opportunities.test.js tests/core/observability/analytics.test.js → 11 pass / 0 fail / exit 0 (re-run by reviewer)
FINDINGS:
  critical: none
  important: none
  minor:
    - Confounded clusters still carry status 'hypothesis' with a populated aggregate estimated_savings (flagged confounded:true and ranked below unconfounded). A stricter reading of "stratified comparison only" could null the aggregate; current behavior is documented in the module header and executor notes — acceptable.
    - criticalPathSpanIds mark()/pathOf() recursion has no explicit cycle guard; malformed cyclic parent_span_id graphs could recurse deeply. TraceSummary producer does not emit cycles — low risk.
    - dominantSpan() classifies orphan spans (declared parent absent) as roots, so an orphan is never the savings candidate unless it is the only measured span — conservative direction, consistent with the no-overclaim rule.
NEXT_STATUS_FOR_INDEX: approved_minor
```

Notes: fingerprint hash correctly excludes IDs/durations/timestamps (shape-only, versioned via metric_version); savings claim only critical-path-attributed pattern-span ms with explicit method field; inconclusive items populate no claim and sort last; dangling evidence refs → TypeError contract verified by test; src/diagnostics untouched (confirmed via diff).

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
