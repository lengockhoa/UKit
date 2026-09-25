# TASK-003 — Registered semantic decisions + bounded fallback + scheduler flag (runtimeDecide.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G3-FR03/04/05), §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/decision/runtimeDecide.js`: `createRuntimeDecider` routes one
ambiguous classified item to `client.requestBatch`, validates the typed
outcome, and maps every failure mode to the frozen conservative Fallback
(SPEC §4). Ship `RUNTIME_DECISIONS` — `runtime.stall_action.v1`,
`runtime.wake_needed.v1`, `runtime.safe_retry.v1` entries conforming to
`validateEntry`/`DECISION_KEY_PATTERN` — composed into a registry via
`createDecisionRegistry([...DECISION_REGISTRY, ...RUNTIME_DECISIONS])`
(shipped catalog is frozen; do not mutate in place). Wire pinned flag
`decisionRuntime.scheduler` (default `off`) into `runtimeConfig.js`'s
per-key validation loop.

## Target Files

- `src/decision/runtimeDecide.js` — new module.
- `src/core/runtimeConfig.js` — add `scheduler: { stage: 'off' }` under
  `decisionRuntime` + extend validation loop `['contract','supervisor']` →
  include `'scheduler'` (errors `decisionRuntime.scheduler must be an object.`).
- `tests/decision/runtimeDecide.test.js` — new test file.
- `tests/decision/flagOffScheduler.test.js` — new parity test file
  (mirror `flagOffSupervisor.test.js`).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | ambiguous item, valid `accepted` batch outcome → TypedDecision returned with chosen candidate + receipt fields | decisionKey matches, schema-valid | injected fake transport returning valid response |
| 2 | edge | transport timeout → `{decidedBy:'fallback', code:'timeout', action:'continue_observe'}` for `runtime.stall_action.v1`; `safe_retry` → `no_retry`; `wake_needed` → `escalate` | frozen map per SPEC §4 | timeout fake transport |
| 3 | edge | invalid/malformed gateway response → `code:'invalid'` Fallback; circuit-open → `code:'unavailable'`; `abstained` outcome → `code:'abstained'`; below-confidenceFloor → `code:'low_confidence'` | all typed, never throw | malformed body / breaker open fakes |
| 4 | edge | flag absent → `decisionRuntime.scheduler.stage` resolves `off`; malformed → `off` + named-key validation error; siblings `contract`/`supervisor` unaffected | parity with flagOffSupervisor | `buildDefaultRuntimeConfig` variants |
| 5 | edge | RUNTIME_DECISIONS entries pass `validateEntry` via `createDecisionRegistry` composition; duplicate-key → reject | registered lookups by decisionKey | composed registry |

## Test Files

- `tests/decision/runtimeDecide.test.js`
- `tests/decision/flagOffScheduler.test.js`

## Verification Commands

```bash
yarn vitest run tests/decision/runtimeDecide.test.js tests/decision/flagOffScheduler.test.js
```

## Acceptance Criteria

- [ ] `createRuntimeDecider` + `RUNTIME_DECISIONS` exported per SPEC §4.
- [ ] Every failure mode → frozen conservative Fallback; zero unhandled
      rejections; fallback never auto-approves retry/escalation-to-action.
- [ ] `decisionRuntime.scheduler` pinned single key, `off` default,
      malformed → `off`, absent → zero `.ukit/storage/agent-runtime/` writes.
- [ ] Gateway called only for `model_decision` items (transport spy).
- [ ] No regression in `tests/decision/` + `runtimeConfig` tests; reviewer
      APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none — code-wise; classified-item shape per frozen SPEC §4)

## Interfaces

- Consumes: `createDecisionClient({config, transport, now}).requestBatch`
  from `src/decision/client.js` (unchanged file — inject fake transport in
  tests); `createDecisionRegistry`/`DECISION_REGISTRY`/`validateEntry` from
  `src/decision/registry.js`; `buildDefaultRuntimeConfig`/
  `resolveConfigStage`/`validateRuntimeConfig` from `src/core/runtimeConfig.js`.
- Produces: `createRuntimeDecider({client, registry?, confidenceFloor?, now?})
  → { decide(item): Promise<TypedDecision|Fallback> }` — `decide` is the
  `decideFn` TASK-002's scheduler expects. `RUNTIME_DECISIONS` catalog for
  registry composition at wiring time.

---

## Discussion

(chưa có comment)

---
