# TASK-004 — G5: shadow quality harness + flag wiring

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G5-FR06/07, §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Two disjoint pieces in one task (same owner, disjoint files):

1. `src/core/agentRuntime/qualityComparison.js` — pure `runQualityShadow`:
   replays recorded fixtures (synthetic ledger `evaluateCompletion` result
   + evidence inputs) through the gate under test and counts agreement
   kinds: `agree` / `stricter` / `looser` / `unverifiable`; a ledger
   release where evidence fails is counted under `falsePassBlocks` —
   measured, not judged. No spawns, no model calls, no writes (queued SPEC
   §13: shadow uses recorded events/synthetic replay only).
2. `src/core/runtimeConfig.js` — add pinned stage keys
   `decisionRuntime.adapters`, `decisionRuntime.context`,
   `decisionRuntime.completion`, `decisionRuntime.quality` (all `{ stage:
   'off' }`) in the existing `decisionRuntime` per-key validation loop
   beside `contract|supervisor|scheduler|vm`.

## Target Files

- `src/core/agentRuntime/qualityComparison.js` — new module.
- `src/core/runtimeConfig.js` — four-key addition only.
- `tests/core/agentRuntime/qualityShadow.test.js` — new test file.
- `tests/core/agentRuntime/flagOffG5.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | fixture where gate=PASS and ledger complete | `agreement:true`, `kind:'agree'`, summary counts exact | recorded PASS fixture |
| 2 | unit | fixture where gate blocks and ledger blocked | `kind:'agree'` | recorded block fixture |
| 3 | edge | fixture where ledger released (`complete:true`) but gate=F FAILED/FIX_REQUIRED | `kind:'stricter'`, counted in `falsePassBlocks` | ledger-release-with-failed-evidence fixture |
| 4 | edge | fixture lacking sufficient recorded data | `kind:'unverifiable'`, counted — never guessed | incomplete fixture row |
| 5b | edge | fixture where gate=PASS but ledger shows `continue:true` (gate looser than ledger) | `kind:'looser'`, counted in summary — distinct from agree/stricter | ledger-incomplete-with-passing-gate fixture |
| 5 | edge | `decisionRuntime.{adapters,context,completion,quality}` absent/malformed | resolves `off`; `buildDefaultRuntimeConfig` exposes all four at `off`; no new `.ukit/storage/agent-runtime/` writes | config fixtures per flagOff.test.js convention |
| 6 | unit | `decisionRuntime.quality:{stage:'shadow'}` (if stage supported) or `off` default | stage resolves; `off` → zero harness output files | per-stage config fixture |

## Test Files

- `tests/core/agentRuntime/qualityShadow.test.js` — cases 1–4.
- `tests/core/agentRuntime/flagOffG5.test.js` — cases 5–6.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/qualityShadow.test.js tests/core/agentRuntime/flagOffG5.test.js
yarn vitest run tests/core/agentRuntime/ tests/decision/   # regression
yarn test   # wave boundary
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] Report is deterministic: same fixtures → identical summary counts
  (run twice in test).
- [ ] Zero side-effecting replay: no `startFn`/spawn/model call inside the
  harness (asserted by injected spies or absence of such params).
- [ ] Four pinned keys, `off` default, malformed → `off`; existing
  `decisionRuntime.*` keys and behavior unchanged.
- [ ] No regression in `tests/core/agentRuntime/` + `tests/decision/`;
  reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- Consumes frozen `CompletionVerdict` shape (SPEC §4) — fixtures built
  literally if TASK-003 lands later in the same wave; `runtimeConfig.js`
  pattern from `flagOffVm.test.js` (G4 precedent).

## Interfaces

- Consumes: `evaluateCompletionEvidence` from TASK-003 for the gate-under-
  test path (same-wave import allowed — different file ownership); ledger
  `evaluateCompletion` result shape as recorded fixture input only.
- Produces: `runQualityShadow({ fixtures }) → { rows, summary }` frozen in
  SPEC §4; four new `decisionRuntime.*` stage keys.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done — scoped suites green; full `yarn test` fails identically on a clean stash baseline (~55 files: consistency/audit/hooks/observability spawn-type failures) → pre-existing worktree-baseline breakage, not attributable to this diff.
- Files: `src/core/agentRuntime/qualityComparison.js` (new), `src/core/runtimeConfig.js` (four pinned keys + validation loop), `tests/core/agentRuntime/qualityShadow.test.js` (new, 8 tests), `tests/core/agentRuntime/flagOffG5.test.js` (new, 5 tests).
- RED: `runQualityShadow` module missing → import failure; flags test failed on absent keys (valid=true, resolve → 'off' via missing path, no `decisionRuntime.quality must be an object.` error).
- GREEN: `vitest run tests/core/agentRuntime/qualityShadow.test.js tests/core/agentRuntime/flagOffG5.test.js` → 13/13 passed; `vitest run tests/core/agentRuntime/ tests/decision/` → 28 files, 286 tests passed.
- Design: `runQualityShadow({fixtures, evaluator?})` is async pure replay. `evaluator` injectable (spy-proven to receive only the recorded `evidence` object); default lazy-imports `./completionGate.js` so the module lands safely when TASK-003 ships same-wave. Ledger verdict mapping per `execution-ledger.mjs evaluateCompletion`: `complete:true` or `continue:false` (loud release) → released; `continue:true` → blocked; non-boolean `continue` → unverifiable. Gate: `PASS` → released; `MORE_EVIDENCE|FIX_REQUIRED|FAILED` → blocked. Kinds: agree / stricter (ledger released where gate blocks; counted in `falsePassBlocks`) / looser (gate released where ledger blocked) / unverifiable (never guessed). Rows + summary frozen; deterministic (double-run asserted equal).
- Config: `decisionRuntime.{adapters,context,completion,quality}` added to `buildDefaultRuntimeConfig` at `{stage:'off'}` and to the existing per-key validation loop — absent → valid + 'off'; malformed → error + 'off'; sibling keys untouched.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (same as EXECUTOR_MODEL — standing Model-Tier Guard Override per PLAN.md applies)
- VERIFICATION_RERUN: `vitest run qualityShadow.test.js flagOffG5.test.js` → 13/13 pass; regression `vitest run tests/core/agentRuntime/ tests/decision/` → 29 files, 298 tests pass.
- Review: verdict mapping faithful to execution-ledger.mjs semantics (`continue:false`/complete → released; `continue:true` → blocked); kinds/falsePassBlocks counting correct; unverifiable never guessed; frozen output; injected evaluator keeps replay side-effect-free; four pinned keys wired into existing validation loop, malformed → error + 'off'.
- Minor (non-blocking): determinism test carries dead code (`verdicts` map + unused `evaluator` fn, `void`ed) — tidy-up only.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C67 precedent). Reviewer independently re-ran Verification Commands.
