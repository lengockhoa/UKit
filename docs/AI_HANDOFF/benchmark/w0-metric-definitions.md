# W0 Metric Definitions — data-foundation G0 (C70)

> 2026-09-25 · baseline_sha `4e5dcdef` (package 3.0.8) · TASK-002.
> Vocabulary for the W0 data-foundation baseline. Supersedes nothing; lineage
> is `benchmark/metric-spec.md` (C56, decision-runtime axis). Later waves
> (G1+) MUST consume this vocabulary verbatim rather than re-defining terms.
> Evidence-only: these are *definitions*, not thresholds. No improvement or
> pass/fail target is stated or implied anywhere in this file.

Each metric is specified with **unit / numerator / denominator / cohort /
missingness / provenance / confidence**.

## 0. Shared conventions

- **UNKNOWN semantics**: a metric whose denominator is zero/invalid or whose
  source data is absent is the literal string `UNKNOWN` — never `0`, `NaN`,
  `Infinity`, or an estimate (convention carried from `metric-spec.md` §5).
- **Token source vocabulary** (`src/core/observability/schema/constants.js`
  `RESOURCE_SOURCES`, frozen set):
  `PROVIDER` | `LOCAL_TOKENIZER` | `ESTIMATED` | `UNKNOWN`.
  `PROVIDER` = reported by the model API; `LOCAL_TOKENIZER` = counted by a
  local tokenizer; `ESTIMATED` = heuristic (e.g. chars/4) — always labeled,
  never silently mixed with `PROVIDER`; `UNKNOWN` = no source recorded.
- **Confidence** is the analyst's stated trust in the *measurement path*,
  one of `high | medium | low`, plus the reason. It never upgrades an
  `UNKNOWN` into a number.
- **Cohort** names the slice of cases the metric aggregates
  (e.g. `golden-success`, `golden-retry`, `golden-gap`, fixture corpus
  scenarios). A cohort below `min_cohort_n` is `inconclusive`, never failed —
  `src/core/observability/evaluation/scorecard.js` `cohortVerdict`.
- **Fixture provenance**: all W0 numbers come from the synthetic seeded
  corpus (`seed=42`, `metric_version: df-m1`). Real-user content: none.

## 1. `latency_to_success`

- **Unit**: milliseconds (integer).
- **Numerator**: critical-path wall duration of the execution trace —
  `summarizeTrace(records).critical_path_ms`, i.e. span-time from
  `execution.started` to terminal `execution.completed`/`execution.failed`.
- **Denominator / cohort**: one value per replayed episode; aggregated as
  `{n, mean, p50, p95}` (nearest-rank) per cohort. Only episodes whose
  outcome resolved (`succeeded` or a closed terminal span) contribute a
  finite value.
- **Missingness**: no terminal execution record → metric is `null` for that
  case and excluded from the distribution; `n` in the distribution counts
  finite values only. A cohort where every case is missing reports
  `{n: 0, mean: null, p50: null, p95: null}`.
- **Provenance**: derived (computed from envelope `dt_ms`/durations, not
  observed from a live clock on the golden corpus; fixture wall clock is
  pinned at `WALL_EPOCH_MS`).
- **Confidence**: medium for fixture replays — timings are authored `dt_ms`
  values, not real latencies; high only when replaying recorded live traces.

## 2. `tokens_to_success`

- **Unit**: token count (integer, dimensionless across providers — do NOT
  compare across engines without a `source` qualifier).
- **Numerator**: `summarizeTrace(records).resource.total_value` — sum of
  `payload.resource.value` over `model.completed` records in the episode,
  including retried attempts.
- **Denominator / cohort**: one value per episode; cohort aggregates as
  `{n, mean, p50, p95}`. Only succeeded episodes contribute.
- **Missingness**: episode has no `model.completed` with a numeric
  `resource.value`, or the episode did not succeed → `null`. Records whose
  `resource.source` is `UNKNOWN` still contribute their recorded `value`;
  the *source mix* (count per `RESOURCE_SOURCES` value) MUST be reported
  alongside the aggregate so `ESTIMATED`/`UNKNOWN` never masquerades as
  `PROVIDER`.
- **Provenance**: observed when `source: PROVIDER`, derived otherwise.
- **Confidence**: high only when 100% `PROVIDER` source; medium for
  `LOCAL_TOKENIZER`; low for `ESTIMATED`/`UNKNOWN` mixes — state the mix.

## 3. `writeOk_rate` — named proxy, never correctness

- **Unit**: ratio in `[0,1]`, rendered as percentage in reports.
- **Numerator**: episodes where the target write/edit operation completed
  with its declared success outcome (`execution.completed` outcome
  `success` carrying a `writeOk`-equivalent terminal signal in the
  scenario's payload contract).
- **Denominator**: episodes that attempted the write operation.
- **Cohort**: per scenario/cohort of the fixture corpus; fixture label
  `writeOk`.
- **Missingness**: episodes aborted before the write step are excluded from
  the denominator (coverage gap, recorded); zero attempted writes → `UNKNOWN`.
- **Provenance**: derived.
- **Confidence**: low *as a correctness signal* — **this is a named proxy
  for completion, never a claim that the output was correct, accepted, or
  useful**. User-level correctness has no objective signal in W0
  (SPEC §7). Reports MUST print the literal label `writeOk_rate (proxy)`
  wherever the number appears.

## 4. `correction_observed`

- **Unit**: boolean per episode; cohort aggregate = count and rate of
  `true`.
- **Numerator**: episodes containing a record with
  `payload.correction_observed === true` or `payload.kind ===
  'user_correction'` (`correctionObserved` in `scorecard.js`).
- **Denominator**: all replayed episodes in the cohort.
- **Cohort**: e.g. `golden-retry` exercises the corrected path;
  `golden-success` exercises the uncorrected path.
- **Missingness**: absent signal → `false` for the episode (absence of a
  correction record is meaningful); an episode whose records fail to
  materialize (`replay.ok === false`) contributes `quality: unknown`, not
  a correction datapoint.
- **Provenance**: derived.
- **Confidence**: high within the authored fixture (the correction record
  is explicit); medium on live traces where corrections may be implicit.

## 5. `cache_coverage` / `context_coverage`

- **Unit**: ratio in `[0,1]` (percentage in reports).
- **Numerator**:
  - `cache_coverage`: records carrying a recognized prompt-cache signal
    (cache-hit fields on model usage records — engine-dependent; omp: hook
    telemetry usage objects) divided by model-usage records where such a
    signal was *expressible*.
  - `context_coverage`: `context.item.injected` records carrying a
    classified `payload.kind`, divided by all `context.item.injected`
    records in the cohort.
- **Denominator**: the expressible/observable set defined above — never
  "all records" (records that cannot carry the signal are excluded, and the
  exclusion count is reported).
- **Cohort**: per engine in the capability map; per scenario in fixtures.
- **Missingness**: engines with no probe surface report `UNKNOWN`
  (claude-code/codex cache cells — see `w0-df-capabilities.yaml`); a zero
  expressible set → `UNKNOWN`, not `0%`.
- **Provenance**: observed on omp hook telemetry; unknown elsewhere.
- **Confidence**: medium on omp (hook surface observed, coverage partial);
  unmeasured elsewhere — never inferred.

## 6. `segment_overhead`

- **Unit**: (a) bytes per retained record — `segment_bytes /
  retained_records`; (b) per-emit latency distribution `{n, p50, p95} ms`
  from `--recorder`.
- **Numerator**: total bytes written to the temp segment store / recorded
  emit latencies.
- **Denominator**: records emitted through `createRecorder` from the seeded
  corpus (n at `4e5dcdef` recorded in `w0-baseline-report.json`).
- **Cohort**: the full synthetic corpus replay (single cohort); `--recorder`
  temp store, local APFS.
- **Missingness**: a lost/corrupt record aborts the run (exit 1) — partial
  overhead numbers are never reported.
- **Provenance**: observed (measured, not estimated).
- **Confidence**: medium — local-filesystem measurement on this host only;
  network-FS overhead is `unknown` per SPEC §7.

## 7. Provenance layers (cross-ref)

`observed | derived | evaluated | decision` — see
`docs/AI_HANDOFF/inventory/w0-glossary.md` for the shared glossary.
Metrics above declare their layer per-row; evaluation-layer verdicts
(`pass|fail|inconclusive`) belong to `scorecard.js`, not this file.
