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

- 2026-09-26T17:59:57+0700 · milestone: C81-fix-round-1 · last-green: 54/54 targeted tests (anomalies+support+digest) · files: src/core/observability/analytics/anomalies.js, src/core/observability/support/projector.js, src/core/observability/privacy/allowlist.js, tests/core/observability/anomalies.test.js, tests/core/observability/support.test.js · drift: privacy/allowlist.js (+dropped_count — real telemetry.dropped records were rejected from support bundles, blinding the drop detector on production data)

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

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: ExecTask011 (feature-implementer)
SUMMARY: analytics/anomalies.js — detectAnomalies(summaries, opts?) → AnomalyRecord[], pure/deterministic, 5 detectors (duration-outlier cohort-relative p50×2, MIN_COHORT=3 floor; retry-storm ≥3 same-op retries; cache-miss-spike ≥3 lookups & misses>2×hits; drop-rate-spike ≥3 telemetry.dropped events; verification-failure-cluster ≥MIN_COHORT failed verification traces per fingerprint cohort). anomaly.detected derived-record skeletons w/ detector/kind/evidence_refs/confidence{STATISTICAL}/cohort_key + origin.derived_from. summary.js gains verification{completed,failed,failed_refs}. projector.js SUMMARY.md gains ## anomalies (failed digests + anomaly:<kind> lines), crash_count (unknown w/o canonical root), anomalies_detected; manifest coverage keys crash_count + anomalies_detected. allowlist.js: attempt_index allowed + REDACTION_VERSION → df-redact-5.
RED_OUTPUT: anomalies.test.js failed to load (module missing); support.test.js 3 new tests failed (no ## anomalies/crash_count).
FILES_CHANGED:
  - src/core/observability/analytics/anomalies.js: NEW
  - src/core/observability/analytics/summary.js: verification field
  - src/core/observability/support/projector.js: anomalies section + crash_count + coverage keys
  - src/core/observability/support/renderer.js: AI_README anomalies line
  - src/core/observability/privacy/allowlist.js: attempt_index, df-redact-5
  - tests/core/observability/anomalies.test.js: NEW (10 tests)
  - tests/core/observability/support.test.js: +3 surfacing tests
VERIFICATION:
  command: npx vitest run tests/core/observability/anomalies.test.js tests/core/observability/support.test.js tests/core/observability/digest.test.js
  result: 51 pass / 0 fail
  command: npx vitest run tests/core/observability
  result: 521 pass / 2 fail — rollout.test.js failures reproduce identically on clean base (stash-verified): yarn-not-on-PATH nested run + docs:render:check DRIFT on untracked generated CLAUDE.md/AGENTS.md absent in worktree. Pre-existing env issue, unrelated.
ISSUES: anomalies.test.js on disk was replaced mid-run (authoritative per Main); implementation adapted — confidence.value is uncapped ratio (>1 allowed), verification-failure-cluster is cohort-level via summary.verification.failed_refs.
NEXT: ready for review

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: FixT011 (feature-implementer)
SUMMARY: Both blocking findings fixed. (1) Span-less event-only traces: the `detectAnomalies` guard required a NON-EMPTY spans array, but `summarizeTrace` legitimately emits `spans: []` for event-only traces (telemetry.dropped/cache/verification records with no span_id) — every projection containing one threw TypeError. Guard now validates the TraceSummary shape (spans array + coverage + durations objects); empty spans are valid and event-level detectors still run (mirrors detectOpportunities guard parity). (2) SUMMARY.md dropped from the byte-cap budget: restructured bundle assembly — the fixed set (README + SUMMARY.md + exact manifest bytes) is re-rendered and charged against maxBytes inside the digest-drop loop; records.jsonl is seeded before manifest sizing (missing file-table entry under-sized the manifest ~80B) and trimmed into the remainder with a 64B wobble reserve covering final-render digit growth. Also added `dropped_count` to ALLOWED_SUPPORT_PAYLOAD_FIELDS — real telemetry.dropped records were being rejected by sanitizeForSupport, blinding the detector on production data.
TEST_PLAN_FOLLOWED: reviewer verdict — regression test per critical (4 new tests)
FILES_CHANGED:
  - src/core/observability/analytics/anomalies.js: guard accepts spans:[] TraceSummaries; contract comment updated
  - src/core/observability/support/projector.js: byte-cap assembly — SUMMARY.md+manifest charged exactly; records seeded + wobble reserve
  - src/core/observability/privacy/allowlist.js: +dropped_count (support payload field)
  - tests/core/observability/anomalies.test.js: +2 tests (span-less valid input, mixed cohort)
  - tests/core/observability/support.test.js: +2 tests (event-only projection, bundle ≤ maxBytes)
TESTS_ADDED:
  - tests/core/observability/anomalies.test.js: 'span-less event-only summaries are valid input', 'mixed cohort does not throw'
  - tests/core/observability/support.test.js: 'span-less event-only traces project without TypeError', 'written bundle never exceeds maxBytes'
RED:
  Pre-fix (source stash-verified): all 4 new tests fail — TypeError 'non-empty spans array' ×2, missing anomaly:drop-rate-spike line, totalBytes 49577 > 40960.
VERIFICATION:
  command: npx vitest run tests/core/observability/anomalies.test.js tests/core/observability/support.test.js tests/core/observability/digest.test.js
  result: 54 pass / 0 fail
  command: npx vitest run tests/core/observability
  result: 561 pass / 2 fail — same 2 rollout.test.js failures as base (yarn-not-on-PATH nested run + docs:render:check DRIFT on untracked generated files; pre-existing env issue, stash-verified by round-1 executor)
ISSUES: none
NEXT: ready for review (fix round 1)

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/anomalies.test.js tests/core/observability/support.test.js tests/core/observability/digest.test.js
  result: 54 pass / 0 fail (12 anomalies, 38 support, 4 digest)
  command: npx vitest run tests/core/observability
  result: 568 pass / 1 fail — sole failure rollout.test.js nested-run timeout (yarn-not-on-PATH env issue, pre-existing on clean base); the release-parity dead-docs failure is gone post TASK-017 fix
TEST_PLAN_COVERAGE: all-followed — +4 regression tests covering both criticals (span-less valid input, mixed cohort, event-only projection, bundle ≤ maxBytes); RED verified by executor stash-run with concrete outputs (TypeError ×2, totalBytes 49577 > 40960)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/observability/support/projector.js:584 — RECORDS_WOBBLE_RESERVE=64 relies on the post-records re-render growing <64B (records.jsonl bytes/checksum digits + truncated_records digit width). Bounded and test-covered at 40960 cap; a pathological digit-width jump would be a warning, not a correctness hole (pruneSupportView still enforces cap).
    - file: src/core/observability/support/projector.js:570 — detectAnomalies re-runs inside the digest-drop loop; bounded by caps.maxDigests=8 so worst case is 9 invocations. Acceptable; not an N+1.
NEXT_STATUS_FOR_INDEX: approved
NOTES: span-less guard fix matches summarizeTrace's real contract (spans:[] for event-only traces); shape check via coverage+durations still TypeErrors on malformed input. dropped_count allowlist add verified against real emitted field (recorder.js:374,382). projectDirName export restored at HEAD (4b77ce2b); telemetryCommand.test.js re-verified 16/16 green.
