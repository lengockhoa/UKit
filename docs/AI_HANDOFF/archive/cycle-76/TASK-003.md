# TASK-003 — Staged controlled-experiment planner (emits, never executes)

- Status: `done`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR05/06/07; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-c: a pure planner that maps a KB optimization entry + a
`computeGateComparison` verdict to staged controlled-rollout actions
(`promote`/`hold`/`kill`) over the existing seam ladder — promotion
requires `verdict:'pass'` AND `controlled_rollout.evidence_refs`;
forbidden failures abort. The planner EMITS intent; it never mutates
config, calls `killSwitch`, or writes anywhere.

## Target Files

- `src/core/observability/evaluation/experimentPlan.js` — NEW pure
  module:
  - `ROLLOUT_ACTIONS = Object.freeze(['promote','hold','kill'])`
  - `planControlledRollout({ optimization, gate } = {}) → { actions[] }`
    - validate `gate` is a GateComparison-shaped object (`verdict` in
      `'pass'|'non-inferior'|'unknown'`) — else throw
      `TypeError` (fabricated gate impossible; mirror evaluation.js
      strictness).
    - `gate.verdict !== 'pass'` → `{ actions: [{ type:'hold',
      reason: verdict }] }` (+ `kill` prepended when
      `gate.forbiddenFailures > 0`, reason `'forbidden-failures'`).
    - `verdict==='pass'` && `optimization.controlled_rollout
      .evidence_refs` non-empty → ordered `promote` actions: for each
      stage of `['shadow','canary','default']`, for each seam the
      stage unlocks (`shadow`→recorder+analytics, `canary`→projector,
      `default`→evaluation), emit `{ type:'promote', seam, stage,
      requires_evidence_refs: true }` in stage-rank order.
    - `verdict==='pass'` && missing evidence_refs → `hold` reason
      `'missing-controlled-rollout-evidence'` — never promote on
      quality signal alone.
    - `abort: true` input flag (e.g. operator-triggered
      rollback_criterion met) → `kill` reason `'abort-requested'`
      regardless of verdict.
  - Freeze result. Pure: no fs, no config imports, no rollout.js
    mutation APIs — MAY import `SEAM_NAMES`/`SEAM_MIN_STAGE` for
    ordering constants only (read-only).
- `tests/core/observability/experimentPlan.test.js` — NEW.

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | pass verdict + evidence refs | promote actions in stage-rank order covering all 4 seams, each `requires_evidence_refs:true` |
| edge | `non-inferior` or `unknown` verdict | exactly one `hold`, zero promote actions |
| edge | pass + forbiddenFailures>0 | `kill` action present; no promote |
| edge | pass but missing controlled_rollout.evidence_refs | `hold` `missing-controlled-rollout-evidence` |
| edge | malformed gate (`{}`) | TypeError |
| edge | `abort:true` + pass verdict | kill, no promote |

## Test Files / Verification

- `tests/core/observability/experimentPlan.test.js`
- `yarn vitest run tests/core/observability/experimentPlan.test.js`
- lint/typecheck: N/A (absent). `yarn test` at wave boundary.

## Acceptance / Dependencies / Interfaces

- [ ] Actions are emitted intent only — module performs no config or
      seam mutation (import-purity pinned by TASK-004).
- [ ] Gate verdict is consumed, never recomputed or weakened.
- [ ] Promotion can never fire on quality signal alone.
Dependencies: none (wave 1). Consumes: `computeGateComparison` output
contract (agentRuntime/evaluation.js — read-only). Produces:
`planControlledRollout` contract consumed by evidence doc.
## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host; standing override C52–C75. Reviewer re-runs
Verification Commands independently.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Status: done — uncommitted, worktree `.worktrees/task-003` only.
- TDD RED (before implementation):

```
FAIL  tests/core/observability/experimentPlan.test.js [ tests/core/observability/experimentPlan.test.js ]
Error: Failed to load url ../../../src/core/observability/evaluation/experimentPlan.js ... Does the file exist?
Tests  no tests
```

- GREEN: `yarn vitest run tests/core/observability/experimentPlan.test.js` → 9/9 pass
  (2026-09-25): promote ordered by `SEAM_MIN_STAGE` rank (shadow→canary→default,
  all 4 seams, `requires_evidence_refs:true`); `non-inferior`/`unknown` → single
  `hold`; forbidden>0 prepends `kill` (`forbidden-failures`); fabricated
  `pass`+forbidden defensive case noted in test comment; missing
  `evidence_refs` → `hold` `missing-controlled-rollout-evidence`; `{}` gate →
  TypeError; `abort:true` → `kill` `abort-requested`; actions frozen.
- Purity: module imports only `SEAM_MIN_STAGE` (read-only) from `../rollout.js`;
  no fs, no config, no `killSwitch`/`resolveSeamConfig` mutation APIs.

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 — Override recorded (standing single-model override C52–C75, approved in-file).
- Verification re-run: `yarn vitest run tests/core/observability/experimentPlan.test.js` → 9/9 pass.
- Diff review: planner emission-only pure — sole import is `SEAM_MIN_STAGE` (read-only) from `rollout.js`; no fs/config/killSwitch/mutation APIs. Promotes ordered by stage rank (shadow→canary→default, all 4 seams, `requires_evidence_refs:true`); `kill` prepended on `forbiddenFailures>0`/`abort`; `hold` otherwise; non-'pass' verdict never promotes; pass-without-evidence → hold `missing-controlled-rollout-evidence`; malformed gate → TypeError. Doc↔impl agreement confirmed.
- Verdict: APPROVED

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
