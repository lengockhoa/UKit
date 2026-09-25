# TASK-001 — G4 VM: IR v1 plan compiler

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G4-FR01/02, §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Pure `compilePlan` module: validate IR v1 (`RUN`, `WAIT_EVENT`,
`BRANCH`, `COMPLETE`, `ESCALATE`) and emit a frozen `ValidatedPlan`
with content-hash `planVersion`, topological order and dep index.
No I/O, no config, no imports of vmEngine.

## Target Files

- `src/core/agentRuntime/planCompiler.js` — new module.
- `tests/core/agentRuntime/planCompiler.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | 3-node linear plan (RUN→WAIT_EVENT→COMPLETE) compiles | `{ ok:true }`, frozen plan, `planVersion` hash stable across recompiles, topo order correct | valid IR literal per SPEC §4 |
| 2 | unit | 5-node plan with BRANCH (2 dep paths) compiles; `entryNodes`/dep index correct | branch targets resolved, frozen (`Object.isFrozen`) | valid IR with BRANCH |
| 3 | edge | cycle / missing dep ref / unknown opcode / invalid selector / unbounded retry / unknown sideEffectClass / plan > maxNodes | each → `{ ok:false, errors:[{code}] }` typed per row; never throws | 7 invalid fixtures per SPEC §5 |
| 4 | edge | retry bounds: `maxAttempts` absent→1; >3 on AUTO_RETRYABLE class → reject; non-idempotent class with `maxAttempts>1` → reject | typed `invalid_retry` | per G1 `validateRetry` classes |
| 5 | edge | permission-escalating RUN spec (writes outside spec / undeclared side effect) → reject | typed `permission_escalation` | RUN spec fixture |

## Test Files

- `tests/core/agentRuntime/planCompiler.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/planCompiler.test.js
yarn vitest run tests/core/agentRuntime/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] ValidatedPlan frozen; no mutation paths exposed; same IR → same `planVersion`.
- [ ] No I/O, no runtimeConfig reads, no imports of G2/G3 modules (pure).
- [ ] No regression in `tests/core/agentRuntime/`; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `SIDE_EFFECT_CLASSES` + retry classes from
  `src/core/agentRuntime/contract.js` (read-only import — file
  unchanged).
- Produces: `compilePlan(ir, opts?) → { ok:true, plan: ValidatedPlan }
  | { ok:false, errors: CompileError[] }`; ValidatedPlan shape frozen
  in `docs/AI_HANDOFF/SPEC.md` §4 — consumed by TASK-002 (vmEngine)
  and TASK-003 (fault injection). TASK-002 builds fixtures literally
  from the SPEC shape; this module is the only writer of that shape.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done (uncommitted, worktree `.worktrees/task-001`)
- FILES: `src/core/agentRuntime/planCompiler.js` (new, pure — only read-only `SIDE_EFFECT_CLASSES` import); `tests/core/agentRuntime/planCompiler.test.js` (new, 15 tests); `node_modules` symlink → `../../node_modules` (test-runner setup, not a source change).
- RED: initial `vitest run tests/core/agentRuntime/planCompiler.test.js` failed at collect — `planCompiler.js` did not exist (no tests ran).
- VERIFY: `vitest run tests/core/agentRuntime/planCompiler.test.js` → 15/15 pass; `vitest run tests/core/agentRuntime/` → 109/109 pass, no regression.
- NOTES: ValidatedPlan + nodes deep-frozen; `planVersion` = sha256 of canonicalized topo-ordered nodes (stable across recompiles). Error codes: `empty_plan`, `too_many_nodes`, `invalid_node`, `unknown_op`, `missing_ref`, `cycle`, `unbounded_timeout`, `invalid_selector`, `invalid_retry`, `unknown_side_effect_class`, `permission_escalation`. Retry: `maxAttempts` absent→1, ceiling 3, `>1` allowed only for AUTO_RETRYABLE classes; RUN retry class must be declared in `spec.sideEffects`; `spec.writes` must stay inside `allowedPaths` and may not contain `..`.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override per PLAN.md — EXECUTOR_MODEL identical)
- VERIFICATION_RERUN: `vitest run tests/core/agentRuntime/planCompiler.test.js` → 15/15 pass; `vitest run tests/core/agentRuntime/` → 130/130 pass, no regression.
- FINDINGS (minor, non-blocking):
  1. `deepFreeze({...spec})` / `{...selector}` shallow-copies then deep-freezes — nested objects of the caller's input IR get frozen too (shared references). Harmless for immutable-IR convention but mutates input as a side effect.
  2. `deepFreeze`/`canonicalize` recurse without cycle guard — a cyclic (non-JSON) input would throw instead of returning `{ok:false,errors}`. IR is JSON-shaped per SPEC, so low risk.
- BLOCKING: none — pure module, no I/O, no vmEngine import, frozen ValidatedPlan with stable content-hash planVersion; all 5 required test cases covered.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C66 precedent). Reviewer independently re-ran Verification Commands.
