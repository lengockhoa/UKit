# TASK-004 — W6 evidence doc + consistency pins

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR08/09; §4; §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-d: write the W6 closed-loop evidence contract doc and pin it
with consistency tests — including prepare-only release posture (no
version bump) and module purity (no fs/config mutation in the new
evaluator/planner modules).

## Target Files

- `docs/AI_HANDOFF/inventory/w6-closed-loop-evidence.md` — NEW:
  findings contract (evidence_refs ≥1 + non-empty
  `alternative_explanations` on promotion; reversal via `supersedes`;
  unsupported coercion); evaluator findings flow (aiPacket →
  `validateEvaluatorFindings` → findings/rejected, advisory
  `unsupported` only, mock-only in CI); controlled-experiment action
  vocabulary (`promote`/`hold`/`kill`, emits-not-executes, stage-rank
  ordering, quality-floor consumption); kill-switch semantics recap
  (absolute global kill, restrictive-only overrides, bound-view kill
  scopes to that seam, re-raise requires explicit per-seam act);
  release-gate evidence (cross-engine note — new modules are pure
  Node, engine-agnostic; package parity via `npm pack --dry-run` +
  rollout.test.js; security gates independent of stage; perf posture
  = suite evidence, no new real-host benchmark); **prepare-only
  release statement — version not bumped, npm parity only required
  if a future cycle bumps**; explicit unknowns from SPEC §6.
- `tests/consistency/w6Evidence.test.js` — NEW: doc file exists and
  names each of `optimizationKnowledge.js`, `findings.js`,
  `experimentPlan.js`, `alternative_explanations`,
  `prepare-only`; source-scan pins: `findings.js` +
  `experimentPlan.js` import no `node:fs` and no `killSwitch`/
  `resolveSeamConfig` mutation usage (allow SEAM constants import);
  construction pin: `recordOptimization` promoted fixture without
  `alternative_explanations` → TypeError; `package.json` `version`
  unchanged vs `git show HEAD:package.json` (prepare-only pin).

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | doc exists, all named symbols/files present | assertions pass |
| edge | findings.js/experimentPlan.js purity scan | no `node:fs` import, no mutation-API import |
| edge | promoted fixture without alternatives | TypeError (imports real module, tmp root) |
| edge | package.json version drift | fails if version bumped this cycle |

## Test Files / Verification

- `tests/consistency/w6Evidence.test.js`
- `yarn vitest run tests/consistency/w6Evidence.test.js`
- `npm pack --dry-run --json`; `git diff --check`
- lint/typecheck: N/A (absent). `yarn test` at wave boundary.

## Acceptance / Dependencies / Interfaces

- [ ] Doc statements match implemented semantics exactly (names
      verified verbatim by the consistency test).
- [ ] Purity + prepare-only pins enforced by test, not by promise.
Dependencies: TASK-001, TASK-002, TASK-003 (wave 2 — doc names
implemented semantics). Produces: W6 G6 exit evidence.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host; standing override C52–C75. Reviewer re-runs
Verification Commands independently.

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: DONE — uncommitted

### RED (before implementation)
```
FAIL  tests/consistency/w6Evidence.test.js > w6 closed-loop evidence contract (G6-FR08/09) > doc exists and names each shipped module, field, and the prepare-only posture
FAIL  ... > every test name cited in the doc exists verbatim in its named suite
Error: ENOENT: no such file or directory, open '.../docs/AI_HANDOFF/inventory/w6-closed-loop-evidence.md'
Tests  2 failed | 3 passed (5)
```

### GREEN (after)
```
Test Files  1 passed (1)
Tests  5 passed (5)
npm pack --dry-run --json → PACK_OK; git diff --check → DIFF_OK
```

### Changes
- `docs/AI_HANDOFF/inventory/w6-closed-loop-evidence.md` (NEW): W6 closed-loop
  evidence contract — findings/KB invariants, evaluator flow
  (aiPacket → validateEvaluatorFindings, advisory `unsupported` only, mock-only
  in CI), planner action vocabulary with shipped signature verbatim
  (`planControlledRollout({ optimization, gate, abort }) → { actions }`),
  kill-switch recap, release-gate evidence, prepare-only statement, SPEC §6
  unknowns. All test citations verified verbatim by the consistency suite.
- `tests/consistency/w6Evidence.test.js` (NEW): 5 pins — doc existence + tokens
  (`optimizationKnowledge.js`, `findings.js`, `experimentPlan.js`,
  `alternative_explanations`, `prepare-only`); verbatim citation validation;
  purity scan (no `node:fs`, no `killSwitch`/`resolveSeamConfig` calls);
  construction pin (promoted w/o alternatives → TypeError, tmp root);
  prepare-only pin (`package.json` version == `git show HEAD:package.json`).

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2
VERDICT: APPROVED — EXECUTOR_MODEL identical to reviewer (same host); covered by standing human override in §Model-Tier Guard Override — recorded and proceeded.
- Verification re-run: `yarn vitest run tests/consistency/w6Evidence.test.js` → 5/5 pass; `npm pack --dry-run --json` → PACK_OK; `git diff --check` → clean.
- Diff review: `findings.js`/`experimentPlan.js` pure (no `node:fs`; only `SEAM_MIN_STAGE` constant import from rollout.js — no killSwitch/resolveSeamConfig calls); planner emits `{promote|hold|kill}` actions only, stage-rank ordering via shared contract; `optimizationKnowledge.js` enforces promoted/applied → `TypeError` on missing `alternative_explanations` + unsupported coercion.
- Doc↔impl agreement: shipped signature `planControlledRollout({ optimization, gate, abort }) → { actions }` stated verbatim w/ explicit SPEC-drift note; prepare-only statement + version pin vs `git show HEAD:package.json`; all test citations verified verbatim by the suite itself.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
