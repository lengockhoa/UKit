# TASK-004 — G6: paired A/B evaluation gate (pass-or-rollback)

- Status: `pending_review`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR04/06, §5, §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build the G6 evaluation gate: `src/core/agentRuntime/evaluation.js`
(`computeGateComparison` on SPEC §4 shapes) plus
`scripts/bench/decision-runtime-variant.mjs` — a variant runner that replays
the frozen `docs/AI_HANDOFF/benchmark/corpus.yaml` through the supervisor +
promotion/resource policies using `decision-runtime-metrics.mjs` unchanged,
and emits `inventory/g6-variant-report.json` with `GateComparison`
(`pass | non-inferior | unknown`). Write
`inventory/g6-preregistration.md` (SPEC §5 contract verbatim + thresholds
chosen from `inventory/baseline-report.*`) **before** running the variant —
the report's verdict is data, and non-`pass` means flags stay `off`
(successful rollback outcome), never a post-hoc re-justification.

## Target Files

- `src/core/agentRuntime/evaluation.js` — new module (`computeGateComparison`).
- `scripts/bench/decision-runtime-variant.mjs` — new runner.
- `docs/AI_HANDOFF/inventory/g6-preregistration.md` — signed contract.
- `docs/AI_HANDOFF/inventory/g6-variant-report.json` — produced by run.
- `tests/core/agentRuntime/evaluation.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | variant within floor + faster → `pass` | `computeGateComparison` returns `verdict:'pass'`, deltas exact | fixture reports: baseline score 1.0, variant 0.98, p95 lower |
| 2 | unit | variant score below floor → `non-inferior` | `score < baseline - 0.05` → `verdict:'non-inferior'` even if faster | variant score 0.90 |
| 3 | edge | any forbiddenFailure → `non-inferior` regardless of score | hard gate dominates | variant score 1.0, forbiddenFailures 1 |
| 4 | edge | `UNKNOWN` score/denominator | verdict `'unknown'` — never waived, never coerced | missing eligible transitions fixture |
| 5 | edge | malformed/missing report inputs | throws typed `EvaluationError` or returns `unknown` — never fabricated pass | `{}`, `null` fixtures |
| 6 | edge | runner smoke (`--runs 1`) on corpus | exit 0, report schema-valid, marked non-comparable; zero external model calls; tokens `UNKNOWN` | live command on 6-scenario corpus |

## Test Files

- `tests/core/agentRuntime/evaluation.test.js` — tests 1–5; test 6 run as a
  live smoke via the Verification Commands (recorded output pasted in
  Executor Report).

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/evaluation.test.js
node scripts/bench/decision-runtime-variant.mjs --runs 1   # smoke: verdict is data
node scripts/bench/decision-runtime-variant.mjs --runs 9   # full paired A/B → inventory/g6-variant-report.json
yarn vitest run tests/core/agentRuntime/                   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] `g6-preregistration.md` committed BEFORE the variant run; thresholds
  traceable to `inventory/baseline-report.*`, not advisor numbers.
- [ ] `GateComparison` implements SPEC §5 exactly: forbidden-failure hard
  gate → 0.05 score floor → p95 wall target; `UNKNOWN` never waived.
- [ ] Full `--runs 9` report written to `inventory/g6-variant-report.json`;
  verdict recorded honestly; non-`pass` → documented as rollback-standing
  (flags remain `off`) — both outcomes valid.
- [ ] No provider-token fabrication (chars/4 banned → `UNKNOWN`); no corpus

## Executor Report

EXECUTOR_MODEL: devin/swe-2

- RED: `vitest run tests/core/agentRuntime/evaluation.test.js` failed at
  import — `Failed to load url ../../../src/core/agentRuntime/evaluation.js
  ... Does the file exist?` (module absent). After implementation: 13/13
  tests pass (tests 1–5 of the required map plus floor/env/frozen edges).
- Implemented `src/core/agentRuntime/evaluation.js`:
  `computeGateComparison({baseline, variant, scoreFloor?})` → frozen
  `GateComparison` per SPEC §4/§5: forbidden-failure hard gate → 0.05 score
  floor → p95 wall target; `UNKNOWN` never waived; env-mismatch and
  smoke-sample recorded as `comparable:false` + `unknown`; malformed reports
  throw typed `EvaluationError`; delta math imports the frozen metric module
  (`UNKNOWN`), never re-implements it. Verdict inversion (`non-inferior` =
  failed the floor) documented per plan-review minor 1.
- Implemented `scripts/bench/decision-runtime-variant.mjs`: replays all 6
  corpus scenarios through the real G2 supervisor (paired baseline+variant
  arms, same host/env fields), applies `selectWaitPolicy` (DurationProfile
  `long-known.promoteAfterMs=29` traceable to baseline-report latency
  reinject-context p50) and `selectResourcePolicy` on every supervisor event;
  caller wall = promoted threshold under `handle`, `processWallMs` recorded
  beside it; zero external model calls; `tokens`/`wakes` honest
  (`UNKNOWN`/0). Emits `VariantReport` + `comparison`.
- `inventory/g6-preregistration.md` written BEFORE any variant run: SPEC §5
  contract verbatim + thresholds sourced to `inventory/baseline-report.json`
  and metric-spec §3/§6, not advisor numbers.
- VERIFY:
  - `vitest run tests/core/agentRuntime/evaluation.test.js` → 13 passed.
  - `node scripts/bench/decision-runtime-variant.mjs --runs 1` → exit 0,
    schema-valid report, `comparable:false` + `sample:smoke` note, zero
    model calls, tokens `UNKNOWN`.
  - `node scripts/bench/decision-runtime-variant.mjs --runs 9` →
    `inventory/g6-variant-report.json` written; verdict **non-inferior**
    (`forbiddenFailures: 27` on the corpus's deliberately-fail scenarios —
    identical on both arms, `qualityDelta: 0`, `wallP95Delta: -23`,
    `comparable: true`). Per SPEC §5 this records a successful rollback
    outcome: promotion/resourcePolicy flags remain `off`.
  - `vitest run tests/core/agentRuntime/` regression → 20 files / 200 tests
    passed.
- Changes left UNCOMMITTED. No corpus or metric-module edits; no stage
  promotion; no chars/4 estimates.

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 (same as executor — standing Model-Tier Guard
  Override per PLAN.md applies).
- VERDICT: **APPROVED**
- VERIFICATION_RERUN: `vitest run tests/core/agentRuntime/evaluation.test.js`
  → 13/13 pass; `decision-runtime-variant.mjs --runs 1` → exit 0,
  `comparable:false` + `sample:smoke`; `--runs 9` →
  `inventory/g6-variant-report.json` re-derived: `verdict=non-inferior`,
  `comparable:true`, `forbiddenFailures:27`, `qualityDelta:0`,
  `wallP95Delta:-16`; `vitest run tests/core/agentRuntime/` → 22 files /
  215 tests pass.
- Preregistration honesty: `g6-preregistration.md` mtimes before the
  variant report; thresholds traceable to `baseline-report.json`
  (`long-known.promoteAfterMs=29` ← `reinject-context.p50`) and metric-spec
  §3/§6, not advisor numbers.
- Verdict derivation: honest per spec. `forbiddenFailures==0` hard gate
  fires on variant `summary.forbiddenFailures=27`, all from the corpus's
  deliberately-fail scenarios (sc-false-completion/unsupported-host/
  crash-mid-operation); identical on the baseline arm (`qualityDelta:0`).
  `non-inferior` = rollback-standing; `decisionRuntime.promotion`/
  `resourcePolicy` remain `stage:'off'` (runtimeConfig.js:471-472).
- Gate logic correct: hard gate → UNKNOWN/non-comparable → 0.05 score
  floor → p95 wall target → pass; `unknown` never waived; malformed inputs
  throw typed `EvaluationError`; deltas rounded 1e-6; result frozen.
- BLOCKING: none.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C68 precedent). Reviewer independently re-ran Verification Commands.
