# TASK-003 — Owned-process supervisor: spawn, lifecycle, cancel, kill switch

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G2-FR01/03/04/07/08), §4, §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/core/agentRuntime/supervisor.js`: `createSupervisor` with
owned-only spawn (process group), lifecycle transitions via
`validateTransition`, bounded event appends via `appendEvent` (transitions and
observation tiers only — no per-tick writes), descendant-aware cancel
(SIGTERM→grace→SIGKILL on the group), tick loop driving the TASK-002
classifier, and the `disableLaunches()`/`enableLaunches()` kill switch.
`reconcile()` delegates to TASK-004's `recovery.js` (leave a thin call only —
do not implement recovery logic here).

## Target Files

- `src/core/agentRuntime/supervisor.js` — new module per SPEC §4.
- `tests/core/agentRuntime/supervisor.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | fast read-only command → handle → `completed` terminal event; slow command → handle with `running`, one persisted terminal event | journal contains valid seq chain | fake spawnImpl + real `/bin/sh -c 'echo ok'` fixture |
| 2 | edge | silent-live process (alive, CPU, no output) → stays `running`, never killed; `silent_live` observation emitted at most once per tier | no killImpl call; ≤1 observation event | `sleep`-like fixture + fake clock |
| 3 | edge | wall timeout → `cancel_pending` → `cancelled`; process group (`sh -c 'sleep 30 & sleep 30'`) fully reaped, no orphan | group kill (-pgid) verified; terminal event | POSIX fixture, `detached` spawn |
| 4 | edge | `disableLaunches()` → `start()` returns `{unsupported,code:'launch_disabled'}`; existing journals/artifacts untouched; `enableLaunches()` resumes | typed refuse + zero fs writes | tmp runtime dir |
| 5 | edge | fs-write counter: N ticks with no transition → zero journal/state appends | no per-tick persistent writes | instrumented appendEvent |
| 6 | edge | ENOSPC on artifact write → typed `failed` event with code, no retry-storm, journal stays valid | `{ok:false}` surfaced as failed not crash | injected ENOSPC write |
| 7 | edge | kill switch engaged while an operation is mid-restart reconciliation → no new launch, evidence preserved, recovery_required recorded | disableLaunches blocks relaunch; journal+artifacts intact | restart fixture + injected flag |

## Test Files

- `tests/core/agentRuntime/supervisor.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/supervisor.test.js
```

## Acceptance Criteria

- [ ] `createSupervisor(opts)` + `start/observe/cancel/disableLaunches/
  enableLaunches/close` per SPEC §4; `reconcile()` thin-delegates to
  `recovery.js` (interface only, may no-op until TASK-004 lands).
- [ ] All transitions validated via `validateTransition`; events via
  `appendEvent`+`validateSemanticEvent`/`validateEventOrder`.
- [ ] Owned-only: never signals a PID it did not spawn (killImpl spy asserts).
- [ ] No per-tick persistent writes; kill switch preserves evidence.
- [ ] No regression; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (ArtifactWriter), TASK-002 (classifyObservation).

## Interfaces

- Consumes: `createArtifactWriter(dir, limits)` (TASK-001);
  `classifyObservation(sample, prev, policy)` (TASK-002);
  `validateTransition`, `isTerminal` (`contract.js`); `appendEvent`,
  `writeOperationState`, `readJournal`, `deriveOperationState`,
  `recoverContinuations` (`eventStore.js`).
- Produces: `createSupervisor({runtimeDir, artifactDir?, config, clock?,
  spawnImpl?, killImpl?, limits})` → Supervisor per SPEC §4; consumed by
  TASK-004 (reconcile call surface) and future G3 caller. Frozen:
  `start()` reject shape `{ unsupported:true, code }` with codes
  `'launch_disabled'|'unsupported_capability'|'invalid_spec'`.

---

## Discussion

(chưa có comment)

---
