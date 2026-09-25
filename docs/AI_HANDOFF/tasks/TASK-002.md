# TASK-002 — Synthetic perturbation detection + replay fidelity pins

- Status: `ready`
- Size: `L`
- Owner: `-`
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

## Reviewer Verdict

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation
structurally unavailable; standing human-approved override per PLAN.md
(C52–C75 precedent). Reviewer independently re-ran Verification Commands.
