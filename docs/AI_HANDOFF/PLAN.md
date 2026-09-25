# PLAN — C68 decision-first-runtime G6 (DR-09 selective optimization)

## 1. Intent and scope

Implement the G6 gate on top of the shipped G1–G5 runtime
(`src/core/agentRuntime/`, `src/decision/runtime*`, 8 pinned `decisionRuntime.*`
flags, all `off`, main @ `2b2c6199`, package 3.0.8): a caller-wait promotion
profile (`selectWaitPolicy`), a resource policy for pressure/coalescing
(`selectResourcePolicy`), flag wiring with safe fallback, and the
pre-registered paired A/B evaluation that decides pass-or-rollback —
never adapting defaults from one noisy run. omp-scoped per
`inventory/g0-verdict.md`. Non-goals per SPEC §3: no G7, no release, no stage
promotion beyond `off`/`shadow`, no new adapters/decision stages, no SQLite,
no ledger edits, no fabricated cost numbers.

## 2. Approach and file ownership

New modules under `src/core/agentRuntime/` beside G1–G5 files:

- `promotion.js` — pure `selectWaitPolicy(profile, operation, resources)`
  (SPEC §4 `WaitPolicy`, `DurationProfile`). Profile injected frozen; no
  config read, no I/O. `handle` only for profile-declared long classes at
  non-`critical` pressure; everything else `foreground` + typed reason.
  Promotion touches *caller wait semantics only* — it never signals/spawns
  an OS process (DR-FR04).
- `resourcePolicy.js` — pure `selectResourcePolicy({cpuPressure,
  eventClass, queueDepth})` (SPEC §4 `ResourceDecision`). Critical classes
  (terminal/failure/permission/user-input) always `emit`; only
  progress-class may `coalesce`/`defer` with bounded `maxDeferMs`; unknown
  class → `emit`.
- `runtimeConfig.js` — add two pinned keys `decisionRuntime.promotion` and
  `decisionRuntime.resourcePolicy` (stage `off` default) in the existing
  per-key validation loop; malformed/absent → `off`, zero writes.
- `evaluation.js` + `scripts/bench/decision-runtime-variant.mjs` — variant
  runner reusing `decision-runtime-metrics.mjs` unchanged; replays the frozen
  `benchmark/corpus.yaml` through supervisor + promotion/resource policies;
  emits `VariantReport` with `GateComparison` against
  `inventory/baseline-report.*`. The preregistration (SPEC §5) is written to
  `inventory/g6-preregistration.md` **before** the variant run.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 (`promotion.js` + tests) + TASK-002 (`resourcePolicy.js` + tests) | Disjoint new files, pure modules, parallel-safe |
| W2 | TASK-003 (flag wiring `promotion`/`resourcePolicy` + supervisor/scheduler integration + flag-off test) + TASK-004 (`evaluation.js`, variant runner, preregistration doc, paired A/B report) | TASK-003 owns `src/core/runtimeConfig.js` diff + `tests/core/agentRuntime/flagOffG6.test.js`; TASK-004 owns `evaluation.js` + `scripts/bench/decision-runtime-variant.mjs` + `inventory/g6-*.md` — disjoint |

W2 ordering: TASK-003 integrates `selectWaitPolicy`/`selectResourcePolicy`
into the supervisor tick / scheduler submit path behind the new stage keys
(imports allowed — W1 lands first). TASK-004 builds `GateComparison` against
the frozen SPEC §4 shapes and may stub promotion/resource inputs in unit
tests; the real variant run executes in Phase 3 after W1+TASK-003 merge.

## 4. Test plan (TDD)

Each task: ≥1 happy + ≥2 distinct edges, named test files, RED→GREEN with
real `RED_OUTPUT`. Location `tests/core/agentRuntime/` (G1–G5 convention).
Full `yarn test` at wave boundary. Lint/typecheck: N/A (no scripts). No real
sleeps >50 ms; pressure simulated via injected `cpuPressure`/queue fixtures;
the A/B comparison unit tests use recorded fixture reports, not a live run —
the live variant run is one command (Verification) whose verdict is data,
recorded in `inventory/g6-variant-report.json`.

G6 fault matrix (SPEC §7): misprofile/cold-start race → `foreground`, no
duplicate spawn/event; `critical` pressure + terminal/progress burst →
progress coalesced, all critical emitted; unknown event class → `emit`;
profile version ≠ 1 → `foreground`; malformed/absent flag → `off`, zero
files; shadow harness replays recorded events only — no side-effecting
duplicate commands; `UNKNOWN` quality score → comparison `unknown`, never
waived.

## 5. Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/promotion.test.js tests/core/agentRuntime/resourcePolicy.test.js
yarn vitest run tests/core/agentRuntime/flagOffG6.test.js tests/core/agentRuntime/evaluation.test.js
yarn test                                                # wave boundary
node scripts/bench/decision-runtime-variant.mjs --runs 9 # paired A/B (verdict is data)
git diff --check
```

## 6. Acceptance Criteria

- SPEC §2 G6-FR01–06 all satisfied and test-covered.
- `off`/`shadow` only; byte-identical prior behavior when flags `off`.
- `inventory/g6-preregistration.md` committed before the variant run;
  `inventory/g6-variant-report.json` recorded after; verdict
  `pass | non-inferior | unknown` — any non-`pass` verdict = rollback stands
  (flags remain `off`), which is itself a successful G6 outcome.
- No fabricated savings: absent provider token data stays `UNKNOWN`.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task; no PASS without
  exercised verification.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C67 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = G6 only (no G7/release); omp-scoped per G0 verdict;
promotion changes caller wait semantics only (no OS-process mutation per
DR-FR04); critical events never dropped under pressure (DR-FR09); quality
floor pre-registered non-inferiority (hard forbidden-failure gate + 0.05
score floor), not post-hoc; wall/resource targets signed before measurement;
rollback = flags `off`, not deletion; no default adaptation from one noisy
run (9-run sample fixed upfront); no chars/4 estimates; waves ≤2 with
disjoint file ownership; every task has happy + ≥2 distinct edges + named
test files + verification commands; override block present.

## Plan Review

REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · VERDICT: **APPROVED-WITH-MINOR**

Coverage of DR-09 is complete: caller-wait promotion (TASK-001/G6-FR01-02),
resource policy (TASK-002/G6-FR03), flag-rollback not deletion
(TASK-003/G6-FR05), pre-registered non-inferiority floor + p95 wall target +
9-run sample + no single-run adaptation (TASK-004/G6-FR04/06, SPEC §5).
Deeper adapter/decision stages correctly declared out of scope pending
measured justification. Waves consistent: W1 pure modules disjoint; W2
depends on W1 for imports; TASK-003/TASK-004 file ownership disjoint.
Acceptance is testable (happy + ≥2 edges each, frozen shapes, flag-off
byte-identity); all Verification Commands runnable — prereqs verified on
disk: `scripts/bench/decision-runtime-metrics.mjs`, `benchmark/corpus.yaml`,
`inventory/baseline-report.*`, `src/decision/runtimeScheduler.js`,
`src/core/runtimeConfig.js` pinned-key loop. Model-Tier Guard Override
present and accurately describes the single-model host.

Minor (non-blocking):
1. `GateComparison.verdict` naming is inverted — `non-inferior` means
   *failed* the non-inferiority floor (TASK-004 tests 2/3). Spec-frozen, so
   keep, but the executor should document the inversion in evaluation.js to
   avoid misreading the report.
2. TASK-001 test 5 asserts "no injected side-effect fn called" but the
   frozen signature `(profile, operation, resources)` injects none — restate
   as determinism-only to avoid a tautological test.
3. TASK-004 test 6 is a live smoke, not vitest; ensure Executor Report pastes
   real output per plan convention.
