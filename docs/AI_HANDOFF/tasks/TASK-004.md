# TASK-004 — Restart reconciliation, fencing, flag wiring, crash-window tests

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G2-FR05/06/08), §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/core/agentRuntime/recovery.js`: `reconcile(supervisorCtx)` that
replays journals+state on supervisor start and applies the SPEC §5 crash-window
table — non-terminal ops with no live owned process → `recovery_required`;
PID-reuse fenced via `(pid, processStartTime)`; stale fencingEpoch →
`stale_owner`; missing terminal events appended once (idempotent on seq);
zero re-spawns for non-idempotent classes. Also wire `decisionRuntime.
supervisor` stage flag (default `off`) into `src/core/runtimeConfig.js` beside
`decisionRuntime.contract`, plus flag-off parity test.

## Target Files

- `src/core/agentRuntime/recovery.js` — new module.
- `src/core/runtimeConfig.js` — add `decisionRuntime.supervisor` stage key
  (default `off`), validation arm mirroring `decisionRuntime.contract`.
- `tests/core/agentRuntime/recovery.test.js` — new test file.
- `tests/core/agentRuntime/flagOffSupervisor.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | crash after `operation.started` committed, process exited while supervisor down → reconcile appends single terminal event (idempotent on seq) | one terminal event; second `reconcile()` adds nothing | journal fixture + fake process table |
| 2 | edge | journal `running`, recorded PID live but startTime mismatch (PID reuse) → `recovery_required`, **zero** killImpl calls | no kill of foreign process | injected fake pid table |
| 3 | edge | crash between spawn and PID/state record → `recovery_required('orphan_possible')`; non-idempotent class never re-spawned | zero spawnImpl calls | journal missing `started` event |
| 4 | edge | stale owner: second instance with lower fencingEpoch → `stale_owner` reject; `write`/`network`/`destructive` classes → `recovery_required`, never auto-retry | typed results | two supervisor ctxs |
| 5 | edge | flag absent/malformed → stage `off`, zero dirs/files under `.ukit/storage/agent-runtime/`; flag on → `createSupervisor` usable | parity test green | fresh tmp project root |

## Test Files

- `tests/core/agentRuntime/recovery.test.js`
- `tests/core/agentRuntime/flagOffSupervisor.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/recovery.test.js tests/core/agentRuntime/flagOffSupervisor.test.js
yarn vitest run tests/core/agentRuntime/   # full module sweep
```

## Acceptance Criteria

- [ ] Every SPEC §5 crash-window row covered by a test where simulatable.
- [ ] Reconcile never spawns, never kills unproven PIDs; a crash cannot
  produce a second side-effecting action.
- [ ] Unsafe retry classes → `recovery_required` post-crash; idempotent
  terminal-event backfill proven by double-`reconcile()`.
- [ ] `decisionRuntime.supervisor` flag pinned (single key, default `off`,
  malformed → `off`); SPEC §8 updated if wording drifts.
- [ ] No regression; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (supervisor `reconcile()` call surface + start/fencingEpoch ctx).

## Interfaces

- Consumes: `createSupervisor` ctx (TASK-003 frozen codes + handle fields
  `(pid, processStartTime, leaseEpoch)`); `contract.js`
  `validateTransition(ctx.fencingEpoch)`, `validateRetry`; `eventStore.js`
  `readJournal`, `deriveOperationState`, `appendEvent`,
  `writeOperationState`, `recoverContinuations`.
- Produces: `reconcileOwnedOperations({runtimeDir, processTable, fencingEpoch,
  launchDisabled}) → RecoveryReport { results: [{operationId, resolution,
  code}] }`; config key `decisionRuntime.supervisor` default `off` — consumed
  by future G3.

---

## Discussion

(chưa có comment)

---
