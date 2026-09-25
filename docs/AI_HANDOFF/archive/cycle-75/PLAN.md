# PLAN — C75 data-foundation W5 G5 (DF-10/11 improvement evidence)

## 1. Intent and scope

Close the W5 G5 gate on main @ `feb0aad2`: negative golden cases,
task/cohort stratification (`task_type`), synthetic perturbation
detection measured against a labeled manifest, replay fidelity stated
with explicit limits, and the W5 evidence contract — over the existing
evaluation/analytics stack (`evaluation/{replay,scorecard,
optimizationKnowledge}.js`, `analytics/{fingerprints,opportunities,
cohorts}.js`, `scripts/bench/data-foundation.mjs`, 20 tests green).
Audit + gap-close + proof, not re-implementation. **Recorder flag stays
`off`; zero producer migration; zero `template_project/` changes; no
model calls; no automatic policy change.** SPEC.md G5-FR01–10 is
normative; gaps GAP-a…e are the work items. Carried answers:
quality > speed > tokens; unknown stays UNKNOWN; detection measured,
never asserted.

## 2. Approach and file ownership

- TASK-001 (corpus + task_type stratification — wave 1):
  - `tests/fixtures/observability/golden/cases.json` — add
    `golden-negative-*` cases (expected `violated` via forbidden-mistake
    hit, `unmet` via missing evidence, `unknown`, and one `SIMULATED`-
    fidelity case) + `task_type` field on every case (e.g.
    `code_edit`, `recall`, `repair`) + negative cases' `pre_registered`
    cohorts. Fixture edit is behavioral input — version stays `df-m1`.
  - `src/core/observability/analytics/cohorts.js` — add `task_type`
    key component (missing → `UNKNOWN`, never dropped/coerced); source
    = summary-level `task_type` when present, else `UNKNOWN`.
  - `src/core/observability/evaluation/scorecard.js` — per-case
    `task_type` carried onto case results; cohort aggregation groups
    by `case.task_type` (fallback `case.cohort`, else `'unknown'`) so
    mixed-task aggregates can't hide per-task regressions.
  - `tests/core/observability/evaluation.test.js` — extend: negative
    cases produce expected negative labels; SIMULATED → `unknown`;
    task_type stratification blocks; mixed-task opposite outcomes stay
    separated.
  - `tests/core/observability/analytics.test.js` — extend:
    `task_type` cohort key, UNKNOWN fallback.
- TASK-002 (perturbation detection + replay fidelity pins — wave 1, parallel):
  - `src/core/observability/evaluation/perturbation.js` — NEW pure,
    seeded module: `mutateCorpus(records|summaries, { seed, mutations })
    → { data, manifest }` implementing labeled mutations
    (drop_record, retry_inflation, cache_miss_spike, orphan_span,
    telemetry_incomplete) and `detectPerturbations(summaries,
    manifest) → { injected, detected, missed[] }` — detection defined
    as fingerprint kind/count divergence or an opportunity cluster
    covering the mutated trace; measured from pipeline output.
  - `scripts/bench/data-foundation.mjs` — add `--perturb` mode:
    seeded mutation of the synthetic corpus → run
    `computeFingerprint`/`detectOpportunities` → print
    `{ injected, detected, missed[] }` report; non-zero exit when
    `missed.length > 0` (reproducible at fixed seed).
  - `tests/core/observability/perturbation.test.js` — NEW: every
    labeled mutation detected; `missed[]` empty; unmutated control
    traces not flagged; seed → identical manifest.
  - `tests/core/observability/evaluation.test.js` — extend (shared
    file with TASK-001? NO — move replay-fidelity pins into
    `tests/core/observability/perturbation.test.js` to keep ownership
    disjoint): CONTEXT/SIMULATED tag→limitations mapping pinned;
    SIMULATED case never yields quality ≠ `unknown`.
- TASK-003 (W5 evidence contract doc + consistency proof — wave 2,
  depends on TASK-001 + TASK-002):
  - `docs/AI_HANDOFF/inventory/w5-evaluation-evidence.md` — NEW:
    corpus layout + negative-case semantics, `task_type` rule,
    perturbation kinds + detection semantics, replay limits (what
    cannot be reconstructed: real wall-clock interleaving, host FS/
    provider state, user acceptance beyond recorded events, cache
    warmth, cross-trace concurrency), evidence-only guarantee,
    unknowns from SPEC §6.
  - `tests/consistency/w5Evidence.test.js` — NEW: cited test names
    exist verbatim; every replay-limitation constant named in the doc;
    no eval/analytics module imports `fs` write APIs outside
    `optimizationKnowledge.js` (source scan pins no-auto-policy);
    `promoted` fixture without evidence refs → TypeError.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 ∥ TASK-002 | Disjoint: TASK-001 owns `cohorts.js`, `scorecard.js`, `evaluation.test.js`, `analytics.test.js`, `golden/cases.json`; TASK-002 owns `perturbation.js` (new), `perturbation.test.js` (new), `data-foundation.mjs`, replay-fidelity pins inside `perturbation.test.js` |
| W2 | TASK-003 | Depends on both W1 (doc names implemented semantics); disjoint files |

## 4. Test plan

TDD where behavior is new: `task_type` key/stratification, negative
labels, SIMULATED gating, each perturbation kind, `--perturb` exit code,
consistency pins — all RED-before-code. Existing observability tests
must stay green; audit-justified edits only. Perturbation tests MUST be
synthetic-but-real: mutations injected by the harness and detected
through the real `computeFingerprint`/`detectOpportunities` path —
never asserted by construction. `tests-map.json` sparse for
observability; Verification Commands name files directly. Full
`yarn test` at wave boundary. Lint/typecheck: N/A (no scripts).
Bench run `node scripts/bench/data-foundation.mjs --perturb` recorded
in executor report.

## 5. Verification Commands

```bash
yarn vitest run tests/core/observability/evaluation.test.js tests/core/observability/analytics.test.js
yarn vitest run tests/core/observability/perturbation.test.js
yarn vitest run tests/consistency/w5Evidence.test.js
node scripts/bench/data-foundation.mjs --perturb
yarn vitest run tests/core/observability/           # slice sweep
yarn test                                           # wave boundary
git diff --check
```

## 6. Acceptance Criteria

- SPEC G5-FR01–10 satisfied; all six gate evidences in SPEC §4 proven by
  named tests: negative labels detected, task_type stratification
  present and separating, every injected perturbation detected
  (`missed[]` empty at fixed seed), CONTEXT/SIMULATED limitations
  declared and SIMULATED→`unknown`, doc limits map to tests/constants,
  no-auto-policy pinned.
- Existing observability tests unchanged-green.
- No diffs in `template_project/`, `emit/`, `segments/`, `privacy/`,
  `support/`, `schema/`, flags, or producer call sites.
- `yarn test` clean at boundary; reviewer APPROVED / APPROVED-WITH-MINOR.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C74 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = W5 G5 only (DF-10/11; no W6 rollout/promotion work);
flag-off honored; audit-first framing verified against on-disk code
(10-case corpus all-POLICY/no negatives → GAP-a real; cohort key lacks
task_type + scorecard cohorts group by cohort string only → GAP-b real;
no mutation/detection harness anywhere → GAP-c real; REPLAY_LIMITATIONS
exists but no CONTEXT/SIMULATED case + unreconstructable list unstated →
GAP-d real; no w5 contract doc → GAP-e real); no-auto-policy asserted as
construction + consistency pin, not promise; ≤2 parallel disjoint
ownership (task_type pins live in TASK-001's evaluation.test.js,
replay-fidelity pins moved into TASK-002's new perturbation.test.js to
avoid shared-file collision); TASK-003 depends on both W1; each task has
exact files, signatures, test files, commands, ≥1 happy + ≥2 edge;
override block present.

## Plan Review Log

## Plan Review

REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override applies — single-model host; claims independently re-verified against source).
Status: **Approved**

- Audit claims verified: corpus has exactly 10 `case_id` entries, all `fidelity.tag=POLICY`, zero `task_type`/negative/`SIMULATED` fields (GAP-a/d real); `cohorts.js:77` key = operation|model_version|token_source|telemetry, no `task_type` (GAP-b real); `scorecard.js:278` groups strictly by `case.cohort` string (confirmed); no perturbation/mutation harness exists (GAP-c real); `replay.js` exports `REPLAY_TAGS`/`REPLAY_LIMITATIONS` but unreconstructable list unstated (GAP-d real); no w5 contract doc (GAP-e real); `optimizationKnowledge.js` throws on promoted/applied without `controlled_rollout.evidence_refs` (`:109-111`) and is the only eval module importing `node:fs` — the TASK-003 fs-write pin is sound.
- Coverage: every G5-FR has a named owner task; gaps a–e → TASK-001/002/003 respectively; SPEC §4 evidences all mapped to named tests or the `--perturb` exit code.
- Waves/deps: W1 file sets are disjoint (TASK-001 owns evaluation.test.js + analytics.test.js; replay-fidelity pins correctly relocated to TASK-002's new perturbation.test.js — no shared-file collision). W2 dependency on both is real (doc names implemented semantics).
- Testability: detection is measured from real `computeFingerprint`/`detectOpportunities` output vs manifest, not asserted by construction; seed→identical manifest pinned; `missed[]` non-empty fails via non-zero exit.
- No-auto-policy: enforced by construction + double-pinned (consistency source scan + fixture rejection test). Recorder flag off, zero template_project/producer diffs respected.
- Minor observations (non-blocking): (1) PLAN §2 names `mutateCorpus` while TASK-002 names `mutateSummaries` — executor should treat task-file signature as normative. (2) SPEC §4.2 asks ≥4 negative cases; TASK-001 should enumerate them (forbidden-hit, unmet, unknown, SIMULATED) to avoid under-delivery. (3) `MIN_COHORT_TRACES=3` means perturbation-opportunity detection on a single mutated trace may return `inconclusive` — TASK-002 already routes telemetry_incomplete through the inconclusive path; apply the same allowance generally.
