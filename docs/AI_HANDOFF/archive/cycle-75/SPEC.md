# SPEC — C75 data-foundation W5 G5 (DF-10/11 improvement evidence)

> Normative target for cycle C75 on main @ `feb0aad2`. Source: queued
> roadmap `docs/AI_HANDOFF/archive/queued/blueprints/data-foundation/PLAN.md` §3 W5 + §4–6 +
> `queued/data-foundation/tasks/DF-10.md`, `DF-11.md`. The W5 evaluation/
> fingerprint stack already exists on main
> (`src/core/observability/analytics/{fingerprints,opportunities,cohorts}.js`,
> `evaluation/{replay,scorecard,optimizationKnowledge,aiPacket}.js`,
> `src/core/agentRuntime/{evaluation,qualityComparison}.js`,
> `scripts/bench/data-foundation.mjs` with `--evaluate`,
> `tests/fixtures/observability/golden/cases.json` 10 cases).
> This cycle is **audit + gap-close + proof**, not re-implementation.
> No automatic policy change: evaluation output is evidence/proposal only
> (guarded by construction in `optimizationKnowledge.js` — pin it).

## 1. Scope

Close W5 G5: a golden corpus with negative cases, task/cohort
stratification, synthetic-but-real perturbation detection, replay
fidelity stated with explicit limits, and a W5 evidence contract.
Recorder flag stays `off`; zero producer migration; zero
`template_project/` changes; no model calls anywhere in
`observability/evaluation`/`analytics` (deterministic, offline, seeded).

## 2. Functional requirements (G5-FR)

| ID | Requirement | Audit status on main |
|---|---|---|
| G5-FR01 | Deterministic structural fingerprints | EXISTS — `fingerprints.js` pure, versioned `FINGERPRINT_VERSION=1`, pattern kind precedence + Simpson's-paradox model-span normalization; 5 tests green |
| G5-FR02 | Opportunity detection with real denominators | EXISTS — `opportunities.js` critical-path-attributed savings, `MIN_COHORT_TRACES=3`, `inconclusive`/`confounded` honesty, evidence-ref contract violation → TypeError |
| G5-FR03 | Outcome/correction evaluation | EXISTS — `scorecard.js` evidence/actions/forbidden/verification/bounds rubric; correction → first answer not accepted success, retry cost included in `tokens_to_success`/`time_to_success_ms` |
| G5-FR04 | Golden corpus + **negative cases** | **GAP-a** — corpus has 10 cases across success/retry/gap cohorts but every case's expected trajectory is positive; no case where a variant is expected to produce `violated`/`unmet`/`unknown` quality. Add `golden-negative-*` cases: expected-forbidden-mistake hit, expected-verification-violated, expected-evidence-unmet — plus one `SIMULATED`-fidelity case asserting `quality:'unknown'` regardless of records. These are the corpus's own ground truth for evaluation correctness |
| G5-FR05 | **Task/cohort stratification** | **GAP-b** — `cohorts.js` keys = operation/model_version/token_source/telemetry only; scorecard cohorts group by `case.cohort` string only. Requirement: `task_type` as a first-class stratum — golden cases carry `task_type`, cohort key gains `task_type` component (missing → `UNKNOWN`, never dropped), scorecard reports per-`task_type` cohort blocks so mixed-task aggregates can't hide per-task regressions (same Simpson's-paradox rule as model/version) |
| G5-FR06 | **Synthetic perturbation detection** | **GAP-c** — nothing today mutates a corpus and verifies detection. Add `scripts/bench/data-foundation.mjs --perturb` (or a dedicated harness module `src/core/observability/evaluation/perturbation.js` — implementer's call, pure + seeded) that applies labeled mutations (dropped-record injection, retry-loop inflation, cache-miss spike, orphan-span injection, telemetry-incomplete flip) to the synthetic corpus with a ground-truth manifest `{ mutation_id, trace_ref, kind }`, then runs `computeFingerprint`/`detectOpportunities` over it: each injected mutation MUST be detected (fingerprint kind/count changes or an opportunity/inconclusive cluster names it) — detection is measured from the pipeline output vs the manifest, never asserted by construction. Report = `{ injected, detected, missed[] }` |
| G5-FR07 | Replay fidelity stated with explicit limits | PARTIAL — `replay.js` has `REPLAY_TAGS` + `REPLAY_LIMITATIONS` and SIMULATED cases can never claim quality. **GAP-d**: no corpus case exercises CONTEXT/SIMULATED (all 10 are POLICY); the *unreconstructable* list is implicit, not stated — doc must name what replay CANNOT reconstruct (real wall-clock interleaving, host filesystem/provider state, user acceptance beyond recorded events, cache warmth, cross-trace concurrency) and pin tag→limitations mapping + SIMULATED→quality-unknown in tests |
| G5-FR08 | Paired variant comparison | EXISTS — `evaluateVariant`/`compareScorecards` (seeded bootstrap, 2000 resamples), `--evaluate` mode over both pre-registered policies, `computeGateComparison` verdict contract upstream |
| G5-FR09 | No automatic policy change | EXISTS by construction — `optimizationKnowledge.js` throws on `promoted`/`applied` without `controlled_rollout.evidence_refs`; `opportunities.js` emits `status:'hypothesis'`. Pin with a consistency test: no `eval`-path module writes config/flags, and every `promoted`-shaped fixture entry without evidence refs is rejected |
| G5-FR10 | W5 evidence contract doc | **GAP-e** — `docs/AI_HANDOFF/inventory/w5-evaluation-evidence.md`: corpus layout + negative-case semantics, task_type stratification rule, perturbation kinds + detection table, replay fidelity limits (what cannot be reconstructed), opportunity/evidence-only guarantee, explicit unknowns |

## 3. Non-goals

No recorder enablement, no canonical-store changes, no memory mutations,
no W6 rollout/promotion machinery (optimization KB exists but this cycle
adds no decision records beyond test fixtures), no AI evaluator calls
(`aiPacket.js` stays a packet builder), no real-host benchmark claims —
all evidence is synthetic-corpus, seeded, deterministic.

## 4. Acceptance (gate evidence)

1. `yarn vitest run tests/core/observability/evaluation.test.js tests/core/observability/opportunities.test.js tests/core/observability/analytics.test.js tests/consistency/w5Evidence.test.js` green.
2. Golden corpus contains ≥4 negative cases; `evaluateVariant` produces the expected negative labels (`violated`, `unmet`, `unknown`, SIMULATED→`unknown`) — detected, not asserted.
3. `task_type` stratification: cohort keys and scorecard cohort blocks carry `task_type`; mixed-task cases with opposite outcomes cannot collapse into one aggregate.
4. Perturbation harness: every labeled injected mutation in the manifest is detected by fingerprints/opportunities output; `missed[]` empty on the synthetic corpus; report reproducible at fixed seed.
5. Replay fidelity: CONTEXT/SIMULATED cases produce their declared limitations; doc lists what cannot be reconstructed and each listed limit maps to a named test or replay limitation constant.
6. Zero automatic policy change: consistency test proves no eval-path module writes config/flags; `promoted` without evidence refs throws.
7. `yarn test` clean at wave boundary; reviewer APPROVED/APPROVED-WITH-MINOR.

## 5. Verification commands

See PLAN §5. Planning-review only: `git diff --check`, `git status`.

## 6. Explicit unknowns carried forward

- Perturbation detection recall on *real* (non-synthetic) traces is
  unmeasured — synthetic detection proves the pipeline sees the injected
  signal, not that it catches every real-world anomaly.
- `MIN_COHORT_TRACES=3` and bound values are heuristic, not
  benchmark-derived; numeric budgets remain a G6 decision.
- `task_type` taxonomy beyond the fixture's two/three labels is open;
  the contract is stratification mechanics, not a closed taxonomy.
- Paired-variant variance on live traces requires real runs; bootstrap
  numbers are fixture-bound.
