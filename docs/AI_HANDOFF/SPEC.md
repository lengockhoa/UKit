# SPEC — C64 decision-first-runtime G2: owned-process supervisor (DR-03, DR-04)

> 2026-09-25. Canonical spec for cycle C64. Scope = queued blueprint
> `queued/decision-first-runtime/PLAN.md` §G2 (line 28) + `SPEC.md`
> DR-FR03–07/10/13, narrowed by `inventory/g0-verdict.md`: **omp host surface
> only** (operation-handle/completion-event `tested`, resume `observed`;
> claude-code `operation-handle: unknown`, codex `completion-event:
> unsupported`). Builds on G1 (C63): `src/core/agentRuntime/contract.js`
> (states/transitions/envelope/retry/fencingEpoch) and `eventStore.js` (JSONL
> journal, guarded state, continuations, crash windows, migration) on main @
> 32d1a874. Baseline: package 3.0.8.

## 1. Problem

G1 froze the contract and durable journal but nothing *runs* operations. G2
adds the opt-in owned-process runner: UKit spawns, observes, caps, cancels and
reconciles processes it actually starts — never processes belonging to a host
tool loop or the user. The fault matrix (queued PLAN §4) must pass:
silent-live vs stall vs timeout, cancel with descendants, ENOSPC, crash
windows, restart reconciliation without unsafe replay. A crash cannot produce
a second side-effecting action.

## 2. Goals

- G2-FR01 **owned-only spawn.** `startOwnedOperation(spec, policy)` launches a
  child process UKit owns (spawn + process-group where supported). It never
  attaches to, signals, or adopts pre-existing/foreign PIDs. `unknown` host
  capability → typed `Unsupported`, no fallback interception.
- G2-FR02 **bounded output artifacts.** stdout/stderr stream to artifact files
  under `.ukit/storage/agent-runtime/artifacts/` with per-stream byte caps,
  total caps, SHA-256 hashes recorded in `artifactRefs[]`, rotation/truncation
  marker, and retention lifecycle. No unbounded capture; no raw output inside
  semantic events (`safePayload` stays ≤32 KiB per contract).
- G2-FR03 **lifecycle + observation.** Handle exposes state per contract
  `OPERATION_STATES`. Liveness (process alive) and progress (new output/CPU)
  are *separate observations*; silence alone never produces a terminal state.
  Distinct detection: `silent-live` (no output, process+descendants alive) vs
  `stalled` (no progress past `stallTimeoutMs`) vs `timeout` (past
  `wallTimeoutMs`). Stall/timeout are configurable per operation; stall is a
  non-terminal observation, timeout escalates to cancel policy.
- G2-FR04 **cancellation with descendants.** `cancelOwnedOperation(handle,
  reason)` transitions `running → cancel_pending`, signals the whole process
  group/tree (SIGTERM → grace → SIGKILL escalation), then `cancelled` with a
  terminal event. Descendants are reaped; no orphans left running.
- G2-FR05 **restart reconciliation.** On supervisor start, journal+state are
  replayed (journal is truth). Operations found in non-terminal state with no
  live owned process resolve to `recovery_required` — never silently re-spawned
  or replayed. PID reuse is fenced: a recorded PID matching a live process not
  provably ours (start-time/lease mismatch) → `recovery_required`, never kill.
  Contract `fencingEpoch`/`stale_owner` guards multi-owner claims; single-owner
  is the default and only supported mode this cycle.
- G2-FR06 **no unsafe replay.** Retry honors `validateRetry` classes: only
  `pure`/`read_only`/`idempotent_write` MAY auto-retry under bounded
  attempts+backoff; `write`/`network`/`destructive`/`unknown` after a crash or
  ambiguous outcome → `recovery_required`. A crash can never produce a second
  side-effecting action.
- G2-FR07 **kill switch.** `decisionRuntime.supervisor.enabled: false` (or a
  runtime `disableLaunches()`) stops *new* launches immediately; in-flight
  operations keep their journals, artifacts and terminal events — evidence is
  preserved, not deleted. Re-enable resumes launches only; nothing auto-replays.
- G2-FR08 **off default + bounded I/O.** Flag key `decisionRuntime.supervisor`
  under the existing `runtimeConfig` feature-stage pattern (default `off`;
  absent/malformed → `off`, zero files, zero behavior change). No per-tick
  persistent writes: events append only on state transitions / artifact
  rotation / terminal outcomes; heartbeat/liveness checks are memory-only.
- G2-FR09 **ENOSPC / crash handling.** Artifact write failure (ENOSPC, EIO)
  → bounded reject: operation fails with typed `failed` event carrying
  `safePayload.error`, artifact refs of what was durably written; supervisor
  stays alive. Supervisor crash mid-operation → §5 crash-window semantics.

## 3. Non-goals (this cycle)

- No G3 decision scheduler, no coalescing/wake-rate logic, no `unic-decision`
  calls.
- No G4 Agent VM/IR compiler or DAG execution; continuations are registered/
  consumed via G1 eventStore only where a caller provides them.
- No claude-code/codex adapter claims — capability-gated, omp-scoped.
- No takeover/interception of host or user processes; no hook-hot-path sync FS.
- No SQLite, no ledger/memory migration, no npm publish / version bump.

## 4. Interfaces (frozen this cycle)

```js
// src/core/agentRuntime/supervisor.js
export function createSupervisor(opts): Supervisor;
// opts: { runtimeDir, artifactDir?, config (stage gate), clock?, spawnImpl?,
//        killImpl?, now?, limits } — injectable for fault injection.
// Supervisor:
//   start(spec, policy) -> Promise<OperationHandle | { unsupported, code }>
//   observe(operationId) -> AsyncIterable<SemanticEvent>
//   cancel(operationId, reason) -> Promise<CancelResult>
//   reconcile() -> Promise<RecoveryReport>   // called once on start
//   disableLaunches() / enableLaunches()     // kill switch
//   close() -> Promise<void>
// spec: { operationId, argv|command, cwd, env?, sideEffectClass,
//         wallTimeoutMs?, stallTimeoutMs?, attempt, fencingEpoch? }
// policy: { maxOutputBytes?, maxStderrBytes?, killGraceMs?, retry? }

// src/core/agentRuntime/artifacts.js
export function createArtifactWriter(dir, limits): ArtifactWriter;
//   open(operationId) -> streams {stdout, stderr}, returns refs on close
//   ref: { path, sha256, bytes, truncated:boolean, stream }
//   write failure → typed ArtifactError('artifact_write_failed'|'enospc')

// src/core/agentRuntime/liveness.js (or folded into supervisor)
export function classifyObservation(sample, prev, policy):
  'live_progressing' | 'silent_live' | 'stalled' | 'exited' | 'timeout';
// pure function; never returns a terminal operation state.
```

`OperationHandle` = `{ operationId, pid, processGroupId?, state, startedAt,
leaseEpoch, artifactRefs[] }`. All terminal/lifecycle transitions go through
`validateTransition`; all persisted events through `appendEvent` +
`validateSemanticEvent`/`validateEventOrder`.

## 5. Crash windows and reconciliation (must be tested)

| Window | Required semantics |
|---|---|
| crash after `start` resolves, before `operation.started` event flush | journal has no start proof → `recovery_required` (`start_unconfirmed`); never re-spawn |
| crash after spawn, before PID/state recorded | PID unknown → `recovery_required` (`orphan_possible`); new owner must NOT kill the possible orphan |
| crash mid-artifact stream | artifact refs record `truncated:true` + bytes written; operation continues or fails typed |
| crash between terminal process exit and terminal event commit | reconcile derives exit from journal tail + state file; appends missing terminal event once (idempotent on seq) |
| restart with journal `running` but no live owned process | `recovery_required` — no auto re-run |
| restart with PID recorded and live process matching start-time/lease | resume observation only; a second supervisor instance with stale fencingEpoch → `stale_owner` reject |
| kill switch active at restart | zero launches; pending ops → `recovery_required` (`launch_disabled`) or explicit drain marking |

## 6. Observation & timeout policy

- Poll liveness on a bounded interval (default 1 s, injectable clock); checks
  are signal-0 / process-group probes + artifact byte-delta — **memory only**.
- `silent_live`: last-output age ≥ `silentAfterMs` but process group alive →
  keep running; may emit a non-terminal `operation.observation` event at most
  once per escalation tier (no per-tick writes).
- `stalled`: no progress ≥ `stallTimeoutMs` → non-terminal observation event;
  escalation policy decides cancel vs continue — never auto-kill from silence
  alone without explicit `stallAction: 'cancel'` in spec policy.
- `timeout`: wall clock ≥ `wallTimeoutMs` → enter cancel path (G2-FR04) with
  `reason: 'wall_timeout'`.

## 7. Acceptance

- Fault matrix green: silent-live not killed; stalled → typed observation;
  timeout → cancel_pending→cancelled with descendants reaped; cancel leaves
  no orphan; ENOSPC → typed failure, supervisor alive; every §5 crash window
  produces `recovery_required` or a single idempotent terminal event — never a
  second side-effecting action.
- Kill switch: launches refused (`launch_disabled`) while journals/artifacts
  preserved; flag absent → zero files, zero behavior change.
- No per-tick persistent writes (assert via fs-write counter in tests).
- `yarn test` green at wave boundary; reviewer APPROVED/APPROVED-WITH-MINOR.

## 8. Open questions / defaults

- Descendant reaping on darwin/arm64: prefer `setsid`/`detached` process group
  + `kill(-pgid)`; fallback: `ps`-based descendant enumeration — both behind
  injectable `killImpl` for fault tests. Windows/network-FS remain `unknown`
  per G0 — not claimed.
- PID-reuse fence: record `(pid, processStartTime)`; match both on reconcile.
- Artifact retention: default keep terminal artifacts; cleanup is a separate
  lifecycle call, never implicit deletion during reconcile.
- omp integration surface: supervisor is a library this cycle; host wiring
  (how an omp session invokes it) is the G3/adapter concern — this cycle
  proves the runner + reconciliation, not a packaged host command.
