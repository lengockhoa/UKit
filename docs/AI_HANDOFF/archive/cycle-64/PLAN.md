# PLAN — C64 decision-first-runtime G2 (DR-03,04 owned supervisor)

## 1. Intent and scope

Implement the opt-in owned-process supervisor on top of the G1 contract and
JSONL event store: spawn/observe/cancel for processes UKit actually owns,
bounded hashed output artifacts, descendant-aware cancellation, silent-live vs
stall vs timeout detection, restart reconciliation with fencing and no unsafe
replay, ENOSPC handling, and a kill switch that stops launches while
preserving evidence. omp host surface only per `inventory/g0-verdict.md`.
`off` default via `decisionRuntime.supervisor` feature-stage flag — absent
flag → zero files, zero behavior change. Baseline: package 3.0.8, main @
32d1a874. Non-goals per SPEC §3: no G3 scheduler, no G4 VM, no host-process
takeover, no SQLite.

## 2. Approach and file ownership

New modules under `src/core/agentRuntime/` beside the existing
`contract.js`/`eventStore.js`:

- `artifacts.js` — bounded stream→file writer, byte caps, SHA-256 refs,
  truncation marker, typed ENOSPC/write errors.
- `liveness.js` — pure observation classifier (silent_live / stalled /
  timeout / exited / live_progressing).
- `supervisor.js` — spawn with process group, lifecycle state machine via
  `validateTransition`, bounded event appends via `appendEvent`, cancel
  escalation, kill switch, reconcile-on-start.
- `runtimeConfig.js` — add `decisionRuntime.supervisor` stage (default `off`)
  beside the existing `decisionRuntime.contract` key.

Artifacts under `.ukit/storage/agent-runtime/artifacts/`; journals/state reuse
G1 layout. Flag-off → supervisor module never instantiated, no dirs created.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 (artifacts.js: bounded writer, caps, hashes, ENOSPC) + TASK-002 (liveness.js: pure classifier + observation policy) | TASK-001 owns `src/core/agentRuntime/artifacts.js` + `tests/core/agentRuntime/artifacts.test.js`; TASK-002 owns `src/core/agentRuntime/liveness.js` + `tests/core/agentRuntime/liveness.test.js` — disjoint, parallel-safe |
| W2 | TASK-003 (supervisor.js: spawn/lifecycle/cancel/descendants/observe + kill switch) + TASK-004 (reconcile-on-start, fencing, crash-window tests, flag wiring, SPEC/PLAN finalize) | TASK-003 owns `src/core/agentRuntime/supervisor.js` + `tests/core/agentRuntime/supervisor.test.js`; TASK-004 owns `supervisor.reconcile` section + `tests/core/agentRuntime/recovery.test.js` + `runtimeConfig.js` diff + `flagOffSupervisor.test.js` |

W2 depends on W1 (supervisor consumes ArtifactWriter + classifier).
TASK-003/004 share `supervisor.js` — ownership split: TASK-003 lands
`createSupervisor` with a `reconcile()` stub; TASK-004 implements the
reconcile body in the same file after TASK-003's API is frozen. Sequenced
inside W2 to avoid a merge hazard, or run parallel only if TASK-004 writes
reconcile into a separate `recovery.js` consumed by supervisor — prefer
separate file `recovery.js` (reconcile exported, supervisor calls it) so W2
stays parallel-safe.

## 4. Test plan (TDD)

Each task: ≥1 happy + ≥2 distinct edge cases, named test files, RED→GREEN
with real RED_OUTPUT. Test location: `tests/core/agentRuntime/` (path
convention established in C63); floor `yarn test:release-core` if selection
ever resolves empty. Full `yarn test` at wave boundary. Lint/typecheck: N/A
(no scripts in package.json). Fault injection via injectable `spawnImpl`,
`killImpl`, `clock`, `now` — no real sleeps >50 ms in unit tests; use a fake
clock and a fixture helper that spawns real short-lived child processes for
the descendant/ENOSPC cases (tmp dir, `/bin/sh`-spawned fixture, skipped on
non-POSIX).

G2 fault matrix (SPEC §5–7): silent-live not killed; stalled → non-terminal
observation; wall timeout → cancel_pending→cancelled; cancel reaps process
group (spawn `sh -c 'sleep 30 & sleep 30'`; assert no orphan); output cap →
truncated artifact + hash matches written bytes; ENOSPC (injected write
failure) → typed failed event, supervisor alive; crash windows per SPEC §5
(kill between start/journal flush, orphan-possible PID-reuse, stale
fencingEpoch → `stale_owner`); unsafe retry class → `recovery_required`;
kill switch → `launch_disabled`, journals/artifacts preserved; flag absent →
no dirs/files; fs-write counter proves no per-tick persistent writes.

## 5. Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/artifacts.test.js tests/core/agentRuntime/liveness.test.js
yarn vitest run tests/core/agentRuntime/supervisor.test.js tests/core/agentRuntime/recovery.test.js tests/core/agentRuntime/flagOffSupervisor.test.js
yarn test   # wave boundary
```

## 6. Acceptance criteria

- Owned-only: supervisor never signals a PID it did not spawn; foreign-PID
  reconcile → `recovery_required`, zero kill calls (assert via killImpl spy).
- Fault matrix in §4 all green, mapped 1:1 to SPEC §5 table.
- No second side-effecting action after crash: replayed reconcile performs
  zero spawns for non-idempotent classes.
- Kill switch: `disableLaunches()` → new `start()` returns
  `{ unsupported, code:'launch_disabled' }`; existing journals/artifacts
  untouched.
- Flag absent → no `.ukit/storage/agent-runtime/` writes (parity test).
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C63 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = G2 only (no G3 scheduler/G4 VM); omp-scoped per G0;
owned-only (no foreign-PID takeover); bounded artifacts; kill switch
preserves evidence; no per-tick persistent writes; off default; waves ≤2
parallel with disjoint file ownership (W2 kept parallel via `recovery.js`
separation); every task has happy + ≥2 distinct edges + test files +
verification commands; override block present.

## Plan Review

REVIEWER_MODEL: devin/swe-2 · REVIEW_TARGET_TYPE: plan · DATE: 2026-09-25

VERDICT: **APPROVED-WITH-MINOR**

Coverage check (SPEC DR-03/04 → tasks): artifacts/caps/hashes/ENOSPC →
TASK-001; silent-live/stalled/timeout classifier → TASK-002; owned-only
spawn, lifecycle, group cancel, kill switch, no-per-tick-writes → TASK-003;
reconcile, PID-reuse fence, `stale_owner`, unsafe-retry → `recovery_required`,
flag wiring + parity → TASK-004. Every SPEC §5 crash-window row is either a
named test or covered by the `reconcile` contract; no second side-effecting
action is asserted via spawnImpl/killImpl spies. Wave deps consistent (W2
depends on W1; W2 parallel-safe via separate `recovery.js`). Acceptance
criteria testable; verification commands runnable; `off`-default parity test
present; Model-Tier Guard Override block present.

Minor findings (non-blocking, fix during execution):
1. Supervisor-level ENOSPC row (SPEC §7 "ENOSPC → typed `failed` event,
   supervisor alive") is named in PLAN §4 but absent from TASK-003's test
   table — TASK-001 only proves `ArtifactError`. Executor must add this
   case to `supervisor.test.js`.
2. SPEC §5 "kill switch active at restart → `recovery_required
   ('launch_disabled')`" has no explicit test row; `reconcile` interface
   accepts `launchDisabled` — add coverage in `recovery.test.js`.
3. TASK-003's `reconcile()` thin-delegation imports `recovery.js` which
   TASK-004 creates in parallel — requires a guarded/no-op fallback so
   supervisor.test.js passes if TASK-003 lands first.
4. TASK-002 edge test 4 ("malformed sample") allows either `silent_live` or
   a validated reject — executor should pin one expectation.
