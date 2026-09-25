# TASK-002 — Synthetic perturbation detection + replay fidelity pins

- Status: `done`
- Size: `L`
- Owner: `DominantDragonfly`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G5-FR06, G5-FR07; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-c/d: build a seeded perturbation harness that injects labeled
mutations into the synthetic corpus and measures — through the real
`computeFingerprint`/`detectOpportunities` path — that each injected
signal is detected; and pin replay fidelity tag→limitations mapping +
SIMULATED quality gating.

## Target Files

- `src/core/observability/evaluation/perturbation.js` — NEW pure module
  (no fs/clock/unseeded randomness; mulberry32 same construction as the
  bench corpus):
  - `mutateSummaries(summaries, { seed, plan? }) → { summaries, manifest }`
    where manifest entries = `{ mutation_id, trace_id, kind, detail }`,
    `kind ∈ { drop_record, retry_inflation, cache_miss_spike,
    orphan_span, telemetry_incomplete }`. Mutations edit the
    TraceSummary/record structures so the downstream pipeline sees a
    genuinely different trace (e.g. drop_record removes a span /
    sets `dropped_records>0`; retry_inflation adds an attempt span /
    raises `retries`; orphan_span rewrites `parent_span_id` to an
    absent id; telemetry_incomplete flips `telemetry_complete=false`).
  - `detectPerturbations(mutatedSummaries, baselineSummaries, manifest)
    → { injected, detected, missed[] }` — detection = fingerprint
    `kind`/`count` divergence vs baseline OR an opportunity cluster
    covering the mutated trace OR (for telemetry_incomplete) the
    `inconclusive` path. Computed from actual pipeline output, never
    from the manifest alone.
- `scripts/bench/data-foundation.mjs` — add `--perturb` mode: build
  corpus summaries → `mutateSummaries` (fixed seed) →
  `computeFingerprint` + `detectOpportunities` → `detectPerturbations`
  → print `{ injected, detected, missed[] }` JSON; exit non-zero when
  `missed.length > 0`; deterministic at the recorded seed.
- `tests/core/observability/perturbation.test.js` — NEW: owns both
  perturbation coverage AND replay-fidelity pins (keeps
  `evaluation.test.js` sole-owned by TASK-001).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | each mutation kind on a clean baseline summary → detected (fingerprint kind/count diverges or opportunity/inconclusive covers the trace) | `missed[]` empty across all 5 kinds | synthetic summaries from corpus generator |
| 2 | edge | unmutated control traces produce zero detections | no false positives | same summaries, empty plan |
| 3 | edge | `telemetry_incomplete` mutation → cluster reported `inconclusive`, never a savings claim | honesty rule holds under mutation | mutation manifest |
| 4 | unit | fixed seed → identical manifest (ids, kinds, trace refs) across two calls | deterministic | seed=42 |
| 5 | unit | `--perturb` bench exits 0 with `missed[]` empty on the shipped corpus; a sabotaged detection (test-seeded manifest entry for an unmutated trace) would surface in `missed` — assert the report shape names it | end-to-end measured, not asserted | run bench in test via child_process or exported runPerturb() — implementer's call, no shell-only test |
| 6 | unit | `replayCase` tag mapping: POLICY→`[]`, CONTEXT→`['imported_content_static_only']`, SIMULATED→`['recorded_inputs_only','no_user_acceptance_observable','no_full_causal_claim']`; unknown tag → POLICY | constants pinned | inline cases |
| 7 | edge | `provenance.source:'support_bundle'` appends `imported_content_static_only` when not already present | recorded rule holds | inline CONTEXT case |

## Test Files

- `tests/core/observability/perturbation.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/core/observability/perturbation.test.js
node scripts/bench/data-foundation.mjs --perturb
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `node scripts/bench/data-foundation.mjs --perturb` exits 0, `missed[]` empty, output recorded in Executor Report.
- [ ] Không regression ở suite liên quan (evaluation/opportunities/analytics green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `computeFingerprint`, `detectOpportunities`, `summarizeTrace`,
  existing `--evaluate` corpus plumbing in `data-foundation.mjs`,
  `REPLAY_TAGS`/`REPLAY_LIMITATIONS`.
- Produces: `mutateSummaries`, `detectPerturbations` (new exports),
  `MUTATION_KINDS` constant, `--perturb` CLI mode + report shape
  (TASK-003 doc names both).

## Discussion

(chưa có comment)

## Executor Report

EXECUTOR_MODEL: devin/swe-2

Implemented on the single-model host under the standing human-approved
override (§Model-Tier Guard Override). All changes left uncommitted in
.worktrees/task-002.

Changes:
- NEW `src/core/observability/evaluation/perturbation.js` — pure module
  (no fs/clock/unseeded randomness; mulberry32 identical to the bench
  corpus generator). Exports `MUTATION_KINDS`,
  `mutateSummaries(summaries, { seed, plan? })` → `{ summaries, manifest }`,
  and `detectPerturbations(mutated, baseline, manifest)` →
  `{ injected, detected, missed[], details[] }`.
  Mutators edit real TraceSummary structures: drop_record removes a span
  and raises drops.dropped_count; retry_inflation appends an
  attempt_index>1 model span and raises retries; cache_miss_spike adds
  misses and recomputes hit_rate; orphan_span rewrites parent_span_id to
  an absent id; telemetry_incomplete flips telemetry_complete=false.
  Candidate selection is eligibility-filtered (e.g. telemetry_incomplete
  only targets telemetry_complete===true traces) so every injected
  mutation is genuinely different from its baseline. Detection is
  measured via real computeFingerprint + detectOpportunities output —
  fingerprint kind/count divergence, or (once the trace is proven
  changed by hash) the cluster's inconclusive/non-clean status; an
  unmutated trace named in the manifest cannot be detected.
- `scripts/bench/data-foundation.mjs` — new `--perturb` mode and exported
  `runPerturb({ quiet })` returning `{ code, report }`; the main() call
  is now guarded by argv[1] === import.meta.url so the script is
  import-safe for tests. Exit non-zero when missed[] is non-empty.
- NEW `tests/core/observability/perturbation.test.js` — 7 tests covering
  every §Test Cases row: all-kinds detection (missed[] empty), empty-plan
  control (zero detections), telemetry_incomplete → inconclusive with
  null savings claim, seed determinism, sabotage named in missed[] plus
  runPerturb end-to-end on the shipped corpus, REPLAY_TAGS /
  REPLAY_LIMITATIONS pins (POLICY→[], CONTEXT→[imported_content_static_only],
  SIMULATED→[recorded_inputs_only, no_user_acceptance_observable,
  no_full_causal_claim], unknown→POLICY), and the support_bundle
  provenance limitation-append rule.

RED paste (first run, before perturbation.js existed):
```
 FAIL  tests/core/observability/perturbation.test.js
 Error: Failed to load url ../../../src/core/observability/evaluation/perturbation.js
  (resolved id: ../../../src/core/observability/evaluation/perturbation.js)
 Test Files  1 failed (1)
```

Verification (run inside .worktrees/task-002):
- `yarn vitest run tests/core/observability/perturbation.test.js` → 7/7 PASS.
- `node scripts/bench/data-foundation.mjs --perturb` → exit 0:
  `{"bench":"perturb","seed":42,"injected":5,"detected":5,"missed":[]}`
- Regression: evaluation.test.js 7/7, opportunities.test.js 5/5,
  analytics.test.js 6/6 PASS; `--analytics` and `--evaluate` exit 0.

## Reviewer Verdict

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation
structurally unavailable; standing human-approved override per PLAN.md
(C52–C75 precedent). Reviewer independently re-ran Verification Commands.
REVIEWER_MODEL: devin/swe-2
VERDICT: APPROVED
Override: EXECUTOR_MODEL == REVIEWER_MODEL (devin/swe-2) — single-model host, standing human-approved override per PLAN.md; proceeded with independent re-verification.
Verification re-run (mainline working tree): `yarn vitest run tests/core/observability/perturbation.test.js` → 7/7 PASS; `node scripts/bench/data-foundation.mjs --perturb` → exit 0, `{"injected":5,"detected":5,"missed":[]}`.
Scrutiny:
- Mutations are REAL edits, not assertions: drop_record splices a span + raises drops counters, retry_inflation appends an attempt_index>1 model span, cache_miss_spike recomputes hit_rate, orphan_span rewrites parent_span_id to an absent id, telemetry_incomplete flips the flag; eligibility filter (telemetry_complete===true) guarantees the mutated trace genuinely differs.
- Detection is measured through real computeFingerprint/detectOpportunities output: hash-divergence gate before inconclusive/opportunity credit — manifest alone cannot claim detection.
- Sabotage: test injects a manifest entry for an unmutated control trace and asserts it is named in missed[] — verified by test Case 5 pass.
- Honesty: telemetry_incomplete → status 'inconclusive', estimated_savings.value null (pinned). Replay fidelity tag→limitations mapping + support_bundle append rule pinned. No automatic policy change.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C75 precedent). Reviewer independently re-ran Verification Commands.
