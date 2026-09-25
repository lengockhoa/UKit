# TASK-004 — Restart reconciliation, fencing, flag wiring, crash-window tests

- Status: `pending_review`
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

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: DONE
- DATE: 2026-09-25

### Files
- `src/core/agentRuntime/recovery.js` — new `reconcileOwnedOperations({runtimeDir, processTable, fencingEpoch, ownerEpoch?, launchDisabled, now?})` → `{ results: [{operationId, resolution, code}] }`. Codes: `start_unconfirmed` / `orphan_possible` / `live_mismatch` / `exited_unconfirmed` / `launch_disabled` / `stale_owner`; resolutions `resumed` / `terminal_appended` / `recovery_required` / `already_terminal` / `already_recovery_required` / `stale_owner`.
- `src/core/agentRuntime/supervisor.js` — minimal `createSupervisor` call surface (start/reconcile/kill-switch/close) so TASK-004's flag-on parity test can exercise the contract; `reconcile()` thin-delegates to `recovery.js`. TASK-003 sibling replaces spawn/lifecycle/observe/cancel bodies in the same wave — coordinate on merge.
- `src/core/runtimeConfig.js` — `decisionRuntime.supervisor: { stage: 'off' }` default beside `contract`; validation arm generalized to a per-key loop (`contract`, `supervisor`) reporting `decisionRuntime.<key> must be an object.` / stage-enum errors; resolver falls back to `off`.
- `tests/core/agentRuntime/recovery.test.js` — 13 tests covering every SPEC §5 crash-window row + zero-spawn/zero-unproven-kill matrix.
- `tests/core/agentRuntime/flagOffSupervisor.test.js` — 6 parity tests mirroring `flagOff.test.js`.

### Design notes
- Journal is truth: `deriveOperationState` wins over the state cache; a state-file-only op with no journal events resolves `start_unconfirmed` (or `orphan_possible` when a `spawned`/`pid` record proves a spawn committed).
- PID-reuse fence: live PID matches only when `processStartTime` also matches — mismatch → `live_mismatch`, never a signal. Kill switch at restart → `launch_disabled` before liveness checks. Stale `fencingEpoch` < recorded owner epoch → `stale_owner` before any durable write.
- Terminal backfill: provably exited (`exitStatus` recorded) → exactly one `operation.transition` append via `appendEvent` (idempotent on seq — second reconcile is a no-op, verified by double-reconcile test). No `exitStatus` → `recovery_required`, never a guessed terminal.
- Reconcile never calls spawn/kill: no such deps are consumed; tests inject spies to prove zero invocations across the matrix.

### Verification
- `vitest run tests/core/agentRuntime/recovery.test.js tests/core/agentRuntime/flagOffSupervisor.test.js` → 19/19 pass.
- `vitest run tests/core/agentRuntime/` → 85/85 pass (no regression).
- `vitest run tests/core/runtimeConfig.test.js` → 71/72 pass; sole failure is pre-existing env gap (`ENOENT .ukit/storage/config.json`, TASK-008 fixture absent in worktree) — unrelated to this diff.
- RED observed first: both suites failed module-missing before implementation.

---

## Reviewer Verdict

- Verdict: **APPROVED-WITH-MINOR**
- REVIEWER_MODEL: devin/swe-2 — same as EXECUTOR_MODEL → standing
  Model-Tier Guard Override (PLAN.md) recorded; review proceeded.
- VERIFICATION_RERUN: `yarn vitest run tests/core/agentRuntime/recovery.test.js
  tests/core/agentRuntime/flagOffSupervisor.test.js` → **19/19 pass**. Full
  `tests/core/agentRuntime/` sweep → 85 pass / 9 fail, all 9 in
  `supervisor.test.js` — sibling TASK-003's missing implementation (already
  judged CRITICAL there); TASK-004's own files contribute zero failures.
- Correctness: `reconcileOwnedOperations` is sound — journal-truth over state
  cache, stale-owner fence checked eagerly AND re-validated inside every
  persist path, `(pid, processStartTime)` PID-reuse fence never signals a
  foreign process, zero spawn/kill deps consumed, idempotent terminal
  backfill proven by double-reconcile. Flag wiring (`decisionRuntime.supervisor`,
  default `off`, malformed → `off`, non-object → named-key error) mirrors the
  pinned `contract` arm exactly; parity tests cover absent/malformed/enabled
  and zero-dir assertions.
- Minor (non-blocking): (1) `Number.isInteger(stateRec?.exitStatus)` means a
  string sentinel (e.g. `'cancelled'`) cannot reach the `'cancelled'` branch —
  falls through to safe `recovery_required`, but the branch is currently
  unreachable; producer is TASK-003's so revisit on merge. (2)
  `PRODUCER_VERSION` is a hardcoded `'3.0.8'` string — drift risk on version
  bumps; prefer resolving from package metadata.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C64 precedent). Reviewer independently re-ran Verification Commands.
