# TASK-001 — G4 VM: IR v1 plan compiler

- Status: `ready`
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
