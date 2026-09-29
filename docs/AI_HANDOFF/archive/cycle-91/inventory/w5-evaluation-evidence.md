# W5 evaluation evidence contract (G5-FR07/09/10)

Cycle C75 · data-foundation W5 G5. This document is the *contract* for what
the W5 improvement-evidence machinery may claim. It claims only what the
named tests prove; `tests/consistency/w5Evidence.test.js` enforces that
every cited test name resolves verbatim and every `REPLAY_LIMITATIONS`
constant appears below.

## 1. Corpus layout and negative-case semantics

Golden corpus: `tests/fixtures/observability/golden/cases.json` —
`{ metric_version, seed, generated_by, pre_registered, cases[] }`.
`pre_registered.policies` names the variants (`baseline`, `variant-b`);
`evaluateVariant(corpus, policyId)` replays each case under each policy.

Each case carries `case_id`, `cohort`, `task_type`, `fidelity.tag`,
`provenance`, `expect`, and `runs` (per-policy compact record lists;
`run.same_as` may alias another policy's run).

Negative-case semantics — the `expect` rubric produces quality labels by
precedence **violated > unmet > unknown > met** (`scorecard.js`):

- `violated` — a `forbidden_mistakes` name is observed in replayed records,
  or `verification.outcome` disagrees with the observed execution outcome,
  or a declared bound is violated.
- `unmet` — required `expect.evidence` semantic names or `expect.actions`
  are missing, with no violation. Never collapsed into violated.
- `unknown` — verification cannot be decided (no outcome record), or a
  bound is unmeasurable, or the case is SIMULATED-tagged.
- `met` — everything required was observed and nothing forbidden was.

`fidelity.tag` meanings (declared by the case, never inferred):

- `POLICY` — recorded under the named policy variant; a full causal claim
  is allowed within the recorded episode.
- `CONTEXT` — recorded context replay; imported content is inert data,
  evaluated statically only.
- `SIMULATED` — inputs/versions replayed without a live host; user
  acceptance is not observable, so quality stays `unknown` and no full
  causal effect may be claimed.

The `golden-negative` cohort is authored to fail honestly: forbidden hits
(`golden-negative-forbidden-01`), missing evidence
(`golden-negative-evidence-01`), undecidable verification
(`golden-negative-unknown-01`), and a SIMULATED case
(`golden-negative-simulated-01`).

**`--evaluate` exits 1 on negative-case strata by design.**
`scripts/bench/data-foundation.mjs` returns exit 1 whenever any scorecard
`verdict === 'fail'` — and a cohort verdict is `fail` as soon as one member
is `violated` or `unmet` (with `n ≥ min_cohort`). The shipped corpus
contains a `golden-negative` cohort engineered to produce exactly those
labels, so `node scripts/bench/data-foundation.mjs --evaluate` reports the
fail verdicts and exits 1. This is the honesty contract — the bench must
surface negative strata, not mask them — proven by
`tests/core/observability/evaluation.test.js#--evaluate reports honest fail verdicts for the negative-case strata`.
Treating that exit code as a CI failure to be "fixed" would invert the
contract.

## 2. `task_type` stratification rule

`task_type` is the first-class stratification axis. `scorecard.js`
`blockKeyOf` keys each scorecard block by `task_type`; a case without one
falls back to its declared `cohort` string, then `unknown`. Analytics
cohorts carry a `task_type` component the same way — a summary without
`task_type` lands in an `UNKNOWN` cohort with its own denominators
(`tests/core/observability/analytics.test.js#summary without task_type lands in an UNKNOWN cohort with its own denominators`).
Mixed-task corpora never pool into a bare global block: two task types
with opposite outcomes stay separated
(`tests/core/observability/evaluation.test.js#two task_types with opposite outcomes stay separated — no pooled pass label`).
The taxonomy itself is open — the contract is the stratification
mechanics, not a closed label set.

## 3. Perturbation kinds and detection semantics

`MUTATION_KINDS` (`evaluation/perturbation.js`) — the complete literal set:

| kind | mutation |
|---|---|
| `drop_record` | removes a span; `drops.dropped_count` rises above 0 |
| `retry_inflation` | adds an `attempt_index > 1` model span; retries rise |
| `cache_miss_spike` | adds cache misses; `hit_rate` recomputed |
| `orphan_span` | rewrites `parent_span_id` to an absent id |
| `telemetry_incomplete` | flips `telemetry_complete = false` |

Detection semantics: `detectPerturbations` measures through the real
pipeline — `computeFingerprint` divergence vs each trace's own baseline
and `detectOpportunities` cluster status — never from the manifest alone.
A mutated trace is detected when its fingerprint kind/count diverges, or
(once hash divergence proves it changed) its opportunity cluster reports
`inconclusive` or a non-clean fingerprint. An unmutated trace claimed in
the manifest cannot be detected. `telemetry_incomplete` is detected via
the honesty path (`inconclusive`), not a fabricated pattern.

`--perturb` report shape (`scripts/bench/data-foundation.mjs`
`runPerturb`): `{ metric_version, bench: 'perturb', seed, corpus,
injected, detected, missed, manifest }`; `manifest` entries are
`{ mutation_id, trace_id, kind, detail }`. Exit 0 when `missed` is empty,
1 otherwise. Deterministic at fixed `seed`.

Proven by:
`tests/core/observability/perturbation.test.js#detects every injected mutation kind through the real pipeline`,
`tests/core/observability/perturbation.test.js#keeps telemetry_incomplete on the inconclusive path`,
`tests/core/observability/perturbation.test.js#is deterministic at a fixed seed`.

## 4. Replay limits — what cannot be reconstructed

Replay (`replayCase`) is read-only and deterministic: it materializes
compact `dt_ms` records into canonical envelopes with derived ids and
clocks. Explicit canonical values win. It cannot reconstruct:

- **Real wall-clock interleaving** — replayed `monotonic_ns` /
  `wall_time_utc` are derived deterministically from `(case_id,
  policy_id, index, dt_ms)` relative to a fixed epoch; true concurrent
  ordering and timing jitter are gone. Constant: `recorded_inputs_only`.
- **Host filesystem / provider state** — replay never touches the live
  host; provider responses and filesystem state exist only as recorded
  inputs. Constant: `recorded_inputs_only`.
- **User acceptance beyond recorded events** — under SIMULATED the user
  is absent, so `correction_observed` / acceptance beyond what was
  recorded is unobservable. Constant: `no_user_acceptance_observable`;
  also `tests/core/observability/evaluation.test.js#SIMULATED tag carries recorded-input limitations and quality stays unknown`.
- **Cache warmth** — cache hits/misses are recorded facts, not
  re-executed state; replay cannot reproduce a warm or cold cache.
  Constant: `recorded_inputs_only`.
- **Cross-trace concurrency** — each case replays one episode; real
  inter-trace contention and its causal effects cannot be claimed.
  Constant: `no_full_causal_claim`.
- **Imported content execution** — bundle-sourced content is static data:
  `imported_content_static_only` (CONTEXT tag and any
  `provenance.source === 'support_bundle'` case). Also
  `tests/core/observability/evaluation.test.js#bundle-sourced case is static-evaluated only: content never executed, zero fs writes`.

Tag → limitation mapping is pinned by
`tests/core/observability/perturbation.test.js#maps fidelity tags to the pinned limitation sets`
and `tests/core/observability/perturbation.test.js#appends imported_content_static_only for support_bundle provenance`.

## 5. Evidence-only guarantee (no automatic policy change)

- Opportunities are **hypotheses**: `detectOpportunities` emits
  `status: 'hypothesis'` clusters over fingerprints — detection output,
  never a policy directive.
- `optimizationKnowledge.js` enforces the lineage invariant by
  construction: `decision: 'promoted'` or `applied: true` REQUIRE a
  non-empty `controlled_rollout.evidence_refs`, else `recordOptimization`
  throws `TypeError`; `decision: 'unsupported'` records can never carry
  `applied: true`; entries lacking evidence refs or a known
  `provenance.source` are stored as `unsupported` — evaluator opinion is
  recorded, never promoted to fact.
- No module on the eval/analytics path writes config, flags, or learning
  artifacts: `evaluation/` holds an fs-write path only inside
  `optimizationKnowledge.js` (which writes solely inside its storage
  `root`), `analytics/` holds none at all, and neither directory
  references `http`/`https`/`fetch`/sockets or `eval`/`new Function`.
  This is proven by construction in
  `tests/core/observability/optimization.test.js#module writes only inside the observability storage root`
  and `tests/core/observability/optimization.test.js#evaluation modules carry no runtime-config write path (source scan)`,
  and re-pinned by `tests/consistency/w5Evidence.test.js`.

## 6. Explicit unknowns carried forward (SPEC §6)

- Perturbation detection recall on *real* (non-synthetic) traces is
  unmeasured — synthetic detection proves the pipeline sees the injected
  signal, not that it catches every real-world anomaly.
- `MIN_COHORT_TRACES = 3` and bound values are heuristic, not
  benchmark-derived; numeric budgets remain a G6 decision.
- `task_type` taxonomy beyond the fixture's labels is open; the contract
  is stratification mechanics, not a closed taxonomy.
- Paired-variant variance on live traces requires real runs; bootstrap
  numbers are fixture-bound.
