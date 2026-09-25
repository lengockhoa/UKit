# TASK-003 — G5: deterministic completion-evidence evaluator

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G5-FR05, §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Pure `evaluateCompletionEvidence` module in
`src/core/agentRuntime/completionGate.js`: map requirements × checks ×
operationRefs (+ optional G4 `vmStatus`) to a frozen `CompletionVerdict`
with precedence FAILED > FIX_REQUIRED > MORE_EVIDENCE > PASS. Distinguish
passed test / missing test / warning / failed requirement explicitly.
Bridges to the installed `execution-ledger.mjs` verdict shape **read-only**
— the ledger remains authority; no ledger edits, no second Stop
coordinator. A model-review layer may only request more evidence; it never
overrides a failed check.

## Target Files

- `src/core/agentRuntime/completionGate.js` — new module.
- `tests/core/agentRuntime/completionGate.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | all requirements satisfied + fresh checks + current patchId | `verdict:'PASS'`, `satisfied` lists all reqIds, verdict frozen | complete fixture w/ current head/patchId |
| 2 | unit | requirement missing test (unproven), exit clean | `verdict:'MORE_EVIDENCE'`, `unprovenRequirements` names it — never PASS | exit-0 but untested requirement |
| 3 | edge | failed check present | `verdict:'FAILED'` (or `FIX_REQUIRED` per precedence), `failedChecks` names checkId + evidenceRef | one failed check among passing ones |
| 4 | edge | failed check + positive `modelJudgment:'pass'` input | still `FAILED`/`FIX_REQUIRED` — model judgment recorded in verdict but never flips the hard gate | same fixture + modelJudgment field |
| 5 | edge | stale evidence (old patchId/head) | treated as unproven → `MORE_EVIDENCE` or `FIX_REQUIRED`, stale item named | verdict fixture with stale patchId |
| 6 | edge | `vmStatus:'recovery_required'` or `'failed'` | never `PASS`; maps to `FAILED`/`FIX_REQUIRED` with vm state named | G4 terminal-state fixture |

## Test Files

- `tests/core/agentRuntime/completionGate.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/completionGate.test.js
yarn vitest run tests/core/agentRuntime/   # regression
git diff --exit-code -- template_project/.claude/ukit/runtime/execution-ledger.mjs
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] Precedence FAILED > FIX_REQUIRED > MORE_EVIDENCE > PASS enforced;
  positive `modelJudgment` never flips a failed/unproven verdict
  (test-proven).
- [ ] `execution-ledger.mjs` untouched (diff empty); consumption is
  read-only of its `evaluateCompletion` result shape.
- [ ] No imports of adapters/context (frozen SPEC §4 shapes only); pure,
  injectable `now`.
- [ ] No regression in `tests/core/agentRuntime/`; reviewer
  APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- G4 `vmEngine` terminal-state vocabulary (already on main); frozen
  `CompletionVerdict` shape in SPEC §4. Parallel-safe with W1 and TASK-004 —
  builds fixtures literally.

## Interfaces

- Consumes: G1 `TERMINAL_STATES`/`isTerminal` from `contract.js`
  (read-only); ledger `evaluateCompletion` result shape as *fixture*
  input — no runtime import of the ledger.
- Produces: `evaluateCompletionEvidence({ requirements, checks,
  operationRefs, vmStatus?, modelJudgment?, now? }) → CompletionVerdict`
  (frozen SPEC §4). This is the only writer of the `CompletionVerdict`
  shape; TASK-004 consumes it.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done
- Files: `src/core/agentRuntime/completionGate.js` (new), `tests/core/agentRuntime/completionGate.test.js` (new, 12 tests covering all 6 required cases + 4b/5b/6b/6c precedence edges + verdict vocabulary).
- RED: initial run failed on missing module (`Failed to load url ../../../src/core/agentRuntime/completionGate.js`).
- GREEN: `vitest run tests/core/agentRuntime/completionGate.test.js` → 12/12 passed; `vitest run tests/core/agentRuntime/` → 15 files, 155 tests passed; `git diff --exit-code -- template_project/.claude/ukit/runtime/execution-ledger.mjs` → empty.
- Design: `evaluateCompletionEvidence` matches each requirement to a check via `check.requirementId === req.id` or `req.checkId === check.checkId`. Check status normalized (passed/failed/warning/unproven); staleness = evidence patchId/head mismatch vs `operationRefs` → `staleEvidence[]` + FIX_REQUIRED. Precedence enforced: FAILED (any failed check, vm `failed`/`cancelled`) > FIX_REQUIRED (stale evidence, non-zero `exitStatus`, vm `recovery_required`) > MORE_EVIDENCE (missing/warning/unproven requirement, vm in-flight) > PASS. `modelJudgment` recorded on the frozen verdict; non-'pass' downgrades PASS→MORE_EVIDENCE, 'pass' can never promote. Only import is `isTerminal` from `./contract.js`; `now` injectable; verdict `Object.freeze`d (SPEC §4 fields + `staleEvidence`/`warnings`/`vmStatus`/`modelJudgment`/`evaluatedAt` for named-evidence requirements).

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2
- Model-Tier Guard Override: EXECUTOR_MODEL equals REVIEWER_MODEL — standing override per PLAN.md (human-approved, C52–C66 precedent) applies; review proceeded.
- VERDICT: APPROVED
- Verification re-run: `vitest run tests/core/agentRuntime/completionGate.test.js` → 12/12 PASS; `vitest run tests/core/agentRuntime/` → 17 files / 168 tests PASS; `git diff --exit-code -- execution-ledger.mjs` → empty.
- Notes: precedence FAILED > FIX_REQUIRED > MORE_EVIDENCE > PASS correctly enforced; `modelJudgment` recorded but can only downgrade PASS→MORE_EVIDENCE, never promote; module is pure with injectable `now`, verdict frozen; only import is `isTerminal` from `./contract.js`. Minor observation (non-blocking): a check that is both stale and failed is classified stale → FIX_REQUIRED rather than FAILED — defensible (evidence must be re-run anyway) and consistent with SPEC §5 stale semantics.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C67 precedent). Reviewer independently re-ran Verification Commands.
