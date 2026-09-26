# Golden rubric — evaluation corpus

This directory holds the golden evaluation rubric for the data-foundation corpus.

- `cases.json` — authored golden cases (TASK-014). Each case declares
  `expect.evidence` / `expect.actions` / `expect.forbidden_mistakes` /
  `expect.verification` / `expect.bounds` — rubric checks, never
  exact-prose equality — plus per-policy `runs` in the compact record
  encoding (`semantic_name`, `span_id`, `parent_span_id`, `dt_ms`,
  `payload`) that `src/core/observability/evaluation/replay.js`
  materializes into canonical envelope records.
- `runs.<policy>.same_as` aliases another policy's run when a variant does
  not change that case.
- `pre_registered` pins cohorts, `min_cohort_n`, versions, and the policy
  ids under comparison — bounds are registered before evaluation, not tuned
  after.
- Corpus: `../corpus.json` is generated deterministically by
  `node scripts/bench/data-foundation.mjs --fixture` (seed=42,
  `metric_version: df-m1`). Do not hand-edit `corpus.json`; regenerate it
  via the bench CLI.
- Evaluation: `node scripts/bench/data-foundation.mjs --evaluate` replays
  both pre-registered policies over `cases.json` and prints the paired
  scorecards + bootstrap variance report.
- `golden-gap` cohort (added C70/W0): gap cases for failure
  (`golden-gap-failure-01`), telemetry.dropped (`golden-gap-dropped-01`),
  and `resource.source: UNKNOWN` (`golden-gap-unknown-01`) — the original
  corpus covered success/retry only.
- `golden-anomaly` + `golden-multiagent` cohorts (TASK-015): multi-span
  failure cascade (`golden-cascade-failure-01`), retry-storm anomaly-positive
  (`golden-anomaly-retry-storm-01`), cache-miss anomaly-positive
  (`golden-anomaly-cache-miss-01`), and a clean multi-agent trace
  (`golden-multi-agent-01`, records carry the v1.1 `agent_id` correlation
  field under one trace_id). A case may declare
  `expect.anomalies.expected_kinds` — the detector kinds (SPEC §5 DF2-FR11)
  that must fire on the replayed run, `[]` meaning "must stay clean".
- Anomalies: `node scripts/bench/data-foundation.mjs --anomalies` replays
  every case under each policy, summarizes the runs, and reports per-case
  signals + detection counts. While `analytics/anomalies.js` (TASK-011) is
  absent the report carries `detector: 'unavailable'` and `anomalies: null`
  per case; once it exists, `expected_kinds` becomes a regression gate
  (unmet or over-fired kinds → exit 1).
