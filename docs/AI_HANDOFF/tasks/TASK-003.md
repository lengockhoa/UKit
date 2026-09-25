# TASK-003 — W5 evidence contract doc + consistency proof

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G5-FR07, G5-FR09, G5-FR10; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-e: write the W5 evaluation-evidence contract (corpus semantics,
task_type rule, perturbation kinds, explicit replay limits, evidence-only
guarantee) and a consistency test proving the doc claims only what tests
prove and that no eval-path code can apply policy.

## Target Files

- `docs/AI_HANDOFF/inventory/w5-evaluation-evidence.md` — NEW:
  - corpus layout: cohorts, negative-case semantics (`violated`/`unmet`/
    `unknown` expectations), `fidelity.tag` meanings;
  - `task_type` stratification rule (cohort-key component + scorecard
    block; UNKNOWN fallback);
  - perturbation kinds table (`MUTATION_KINDS` literals) + detection
    semantics + `--perturb` report shape;
  - replay limits — what CANNOT be reconstructed: real wall-clock
    interleaving, host filesystem/provider state, user acceptance beyond
    recorded events, cache warmth, cross-trace concurrency; each listed
    limit maps to `REPLAY_LIMITATIONS` constants or named tests;
  - evidence-only guarantee: opportunities are hypotheses,
    `optimizationKnowledge` `promoted`/`applied` requires
    `controlled_rollout.evidence_refs`, no module writes config;
  - explicit unknowns from SPEC §6.
- `tests/consistency/w5Evidence.test.js` — NEW:
  - every test name cited in the doc exists verbatim in the named suite;
  - every `REPLAY_LIMITATIONS` constant appears in the doc's limits list;
  - source scan: no `fs.writeFile|appendFile|mkdir|rm` import in
    `src/core/observability/evaluation/` outside
    `optimizationKnowledge.js`, none in `analytics/` at all; no
    `http|https|fetch|socket` in either dir; no `eval(`/`new Function`;
  - fixture-driven: an optimization entry `decision:'promoted'` without
    `controlled_rollout.evidence_refs` → `TypeError`;
    `decision:'unsupported'` with `applied:true` → `TypeError`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | doc-cited test names resolve verbatim in `evaluation/perturbation/analytics.test.js` | zero dangling citations | written doc |
| 2 | unit | every `REPLAY_LIMITATIONS` tag's limitation strings appear in doc limits section | constant→doc parity | replay.js exports |
| 3 | unit | source scan: eval dir has fs-write imports only in `optimizationKnowledge.js`; analytics dir has none; no network/eval refs anywhere under both | no-auto-policy by construction | repo files |
| 4 | edge | `promoted` entry without evidence refs → TypeError; `unsupported`+`applied:true` → TypeError; valid hypothesis → `{id}` | lineage honesty | optimizationKnowledge + temp store |
| 5 | edge | doc names every `MUTATION_KINDS` literal and the `--perturb` report fields | report contract documented | perturbation.js exports |

## Test Files

- `tests/consistency/w5Evidence.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/consistency/w5Evidence.test.js
yarn vitest run tests/core/observability/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (task_type + negative-case semantics the doc names)
- TASK-002 (MUTATION_KINDS + --perturb report + replay pins the doc names)

## Interfaces

- Consumes: TASK-001 corpus/scorecard changes, TASK-002 exports +
  `--perturb` output shape, `REPLAY_LIMITATIONS`,
  `optimizationKnowledge.js` invariants.
- Produces: `inventory/w5-evaluation-evidence.md` contract;
  `w5Evidence.test.js` consistency suite.

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Status: done — uncommitted (per contract).
- Files: `docs/AI_HANDOFF/inventory/w5-evaluation-evidence.md` (NEW, GAP-e contract:
  corpus layout + negative-case semantics + fidelity tags; task_type rule;
  MUTATION_KINDS table + `--perturb` report shape; replay limits each mapped
  to a `REPLAY_LIMITATIONS` constant or named test; evidence-only guarantee;
  SPEC §6 unknowns; **`--evaluate` exits 1 on negative-case strata BY DESIGN**
  documented in §1), `tests/consistency/w5Evidence.test.js` (NEW, 5 tests).
- RED (doc absent): `yarn vitest run tests/consistency/w5Evidence.test.js`
  → 3 failed / 2 passed; failures: `ENOENT … w5-evaluation-evidence.md` on
  citation/REPLAY_LIMITATIONS/MUTATION_KINDS tests; honesty tests
  (source scan + TypeError invariants) already green.
- GREEN: same command → 5/5 PASS.
- `yarn vitest run tests/core/observability/` → 424 passed, 1 failed:
  `rollout.test.js > npm pack version === package.json …` fails inside
  `yarn docs:render:check` subprocess (`DRIFT CLAUDE.md / AGENTS.md`) —
  pre-existing environmental drift, reproduced identically on `main`
  (generated instruction files absent in this worktree); unrelated to this
  change (no rollout/docs-render files touched).

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 — same-tier as executor; standing human-approved
  override already on file below (single-model host).
- Verdict: **APPROVED** — contract ↔ impl agreement verified.
- Re-ran §Verification: `tests/consistency/w5Evidence.test.js` → 5/5 PASS;
  `tests/core/observability/` → 424 passed / 1 pre-existing environmental
  failure (`rollout.test.js` docs:render:check drift — generated instruction
  files absent in this worktree; unrelated to this change).
- Doc↔impl: `violated>unmet>unknown>met` precedence matches scorecard.js;
  UNKNOWN/task_type block keys, MUTATION_KINDS table, `--perturb` report
  shape, and every REPLAY_LIMITATIONS constant ↔ §4 mapping confirmed by
  the consistency suite (doc cites named tests; citations resolve verbatim).
- Exit-1-by-design: §1 documents `--evaluate` exits 1 on negative-case
  strata as the honesty contract, citing the honest-fail-verdicts test.
- REPLAY_LIMITATIONS: §4 lists each limit (wall-clock interleaving, host
  fs/provider state, user acceptance, cache warmth, cross-trace
  concurrency, imported-content execution) mapped to a constant or named
  test — explicit.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation
structurally unavailable; standing human-approved override per PLAN.md
(C52–C75 precedent). Reviewer independently re-ran Verification Commands.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C75 precedent). Reviewer independently re-ran Verification Commands.
