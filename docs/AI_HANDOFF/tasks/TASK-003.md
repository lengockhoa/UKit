# TASK-003 — Owned-process supervisor: spawn, lifecycle, cancel, kill switch

- Status: `done`
- Owner: `-`
- Reviewer: `IndividualUnicorn`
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

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Status: `pending_review`
- Implemented `src/core/agentRuntime/supervisor.js`: `createSupervisor` with
  owned-only detached process-group spawn, serialized per-op transition chain
  (journal seq safety under exit/cancel races), `appendEvent`-bound writes only
  on transitions/observation tiers, SIGTERM→grace→SIGKILL group cancel via
  injectable `killImpl` (memory-only liveness — no signals on foreign PIDs),
  `disableLaunches()/enableLaunches()` kill switch preserving evidence,
  `reconcile()` thin-delegating to `recovery.js` (safe no-op `{results:[]}`
  while TASK-004 is absent), `close()` reaps in-flight owned children.
- New `tests/core/agentRuntime/supervisor.test.js` (9 tests): fast/slow
  lifecycle + seq chain, silent-live never killed (≤1 observation), wall
  timeout → cancel_pending→cancelled with `-pgid` group reap, kill switch
  typed refuse + zero writes + resume, invalid_spec, per-tick write counter,
  injected ENOSPC → typed `failed`, kill-switch-mid-reconcile evidence.
- RED: suite failed at import (module absent) before implementation.
- VERIFY: `node_modules/.bin/vitest run tests/core/agentRuntime/supervisor.test.js`
  → 9/9 passed; `node --check` clean. Changes UNCOMMITTED.
- Note: real `FileHandle` exposes `.sync()` (not `.fsync()`); supervisor
  supplies a tolerant default `fsyncImpl` — TASK-001's injected-deps path
  unchanged. `decisionRuntime.supervisor` config key belongs to TASK-004.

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

## Fix Round 1

- Fixer: ConcernedHeron (task subagent)
- Reviewer verdict: CRITICAL — tree contained only the 90-line TASK-004 stub;
  real implementation lost to a copy-back race. Test file survived.
- Re-implemented `src/core/agentRuntime/supervisor.js` in full: owned
  detached process-group spawn, serialized per-op transition chain
  (gap-free seq under exit/cancel races), `validateTransition` +
  `appendEvent`/`writeOperationState` on transitions only (never per-tick),
  liveness classifier ticks via injectable clock, one observation per tier,
  SIGTERM→killGraceMs→SIGKILL group cancel via `killImpl(-pgid)`,
  ENOSPC/other artifact errors → typed `failed` with `error.code`,
  kill switch (`{unsupported,code:'launch_disabled'}`, zero fs writes,
  evidence preserved; `config.enabled===true` also enables the surface for
  embedders without stage flags), `close()` bounded wait on the REAL clock,
  `reconcile()` thin-delegates to recovery.js (dynamic import + safe
  `{results:[]}` fallback). FileHandle `.sync()` handled by tolerant
  default `fsyncImpl`.
- VERIFY: `vitest run tests/core/agentRuntime/supervisor.test.js` → 9/9
  passed; `vitest run tests/core/agentRuntime/` → 94/94 passed.
  Changes left UNCOMMITTED.


---

## Reviewer Verdict (Round 2)

- REVIEWER_MODEL: devin/swe-2
- Reviewer: IndividualUnicorn (code-reviewer, devin/swe-2 — same tier as
  executor; standing Model-Tier Guard Override per PLAN.md applies).
- VERDICT: APPROVED.
- Blocking resolved: `src/core/agentRuntime/supervisor.js` is the real
  508-line implementation (was the 90-line TASK-004 stub in round 1).
- Verification re-run: `yarn vitest run
  tests/core/agentRuntime/supervisor.test.js` → 9/9 passed;
  `yarn vitest run tests/core/agentRuntime/` → 94/94 passed (8 files).
- Contract confirmed: owned-only signaling (`killImpl(signal, -op.pgid)`,
  only supervisor-spawned pgids); `validateTransition` on every
  transition; `appendEvent`/`writeOperationState` on transitions and
  observation tiers only (no per-tick writes); `disableLaunches()` →
  typed `{unsupported:true, code:'launch_disabled'}` refuse preserving
  evidence; `reconcile()` thin-delegates to `recovery.js`
  (`reconcileOwnedOperations`, safe `{results:[]}` fallback).
- All acceptance criteria met; no regression observed. Changes committed
  at b089d045.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C64 precedent). Reviewer independently re-ran Verification Commands.
