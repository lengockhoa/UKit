# SPEC — C65 decision-first-runtime G3: decision scheduling (DR-05)

> 2026-09-25. Canonical spec for cycle C65. Scope = queued blueprint
> `queued/decision-first-runtime/PLAN.md` §G3 (line 29) + `SPEC.md`
> DR-FR08–09/14, narrowed by `inventory/g0-verdict.md`: **omp host surface
> only**. Builds on G1+G2 on main @ 27fe9bf5: `src/core/agentRuntime/`
> (contract.js, eventStore.js, supervisor.js, recovery.js, artifacts.js,
> liveness.js) and `src/decision/` (client.js, registry.js, protocol.js,
> statePacket.js — typed bounded `requestBatch` over the configured
> `unic-decision` gateway, circuit breaker, injectable transport). Baseline:
> package 3.0.8.

## 1. Problem

G2 runs owned operations and emits lifecycle/observation events, but every
event → next-action decision currently has no scheduling owner. G3 adds the
decision layer: a deterministic pre-filter decides known signals locally
(never calls a model), only genuinely ambiguous items reach the configured
`unic-decision` gateway, and a bounded scheduler coalesces bursts without
ever dropping terminal/failure/permission events. Gateway timeout, invalid
output, low confidence or unavailability fails safe through a typed bounded
fallback — never a crash, never an unsafe action. Gateway cost/latency are
measured, not assumed: `unic-decision` is owner-classified as local/fast/
near-zero-cost, but this cycle produces an evidence file, not a claim.

## 2. Goals

- G3-FR01 **deterministic pre-filter.** `classifyRuntimeEvent(event)` maps
  each incoming `SemanticEvent`/observation to a local action before any
  model call: terminal transitions (`completed`/`failed`/`cancelled`) →
  `local_transition`; known liveness classes (`live_progressing`,
  `silent_live`) → `local_observation`; `stalled`/`timeout` with explicit
  spec policy → policy-driven `local_action`; unrecognized/ambiguous payload
  → `model_decision`; permission/security-relevant → `escalate`. A pure
  function — no I/O, no config, no gateway. Known signals NEVER reach the
  model (assert via transport spy = 0 calls).
- G3-FR02 **bounded scheduler.** `createScheduler(opts)` accepts classified
  items in three priority tiers: `critical` (terminal/failure/cancel/
  permission/user-input — never dropped, never coalesced), `decision`
  (ambiguous items awaiting `decideFn`), `progress` (redundant progress —
  coalesced by key within `coalesceWindowMs`, latest wins). Queue bounds:
  `maxQueue` reject-with-typed-error on non-critical overflow; `critical`
  bypasses the bound. Burst of 1,000 progress + interleaved failure →
  failure is processed, progress drains to ≤1 model call per coalesce key.
- G3-FR03 **registered semantic decisions.** New registry family
  `runtime.*.v1` entries (e.g. `runtime.stall_action.v1`,
  `runtime.wake_needed.v1`, `runtime.safe_retry.v1`) follow the existing
  `DECISION_KEY_PATTERN`/`validateEntry` contract. `runtimeDecide(item)` →
  `client.requestBatch` for exactly one ambiguous item; schema-validates the
  response; deadline + circuit breaker inherited from client.
- G3-FR04 **bounded fallback.** timeout / invalid / `abstained` /
  `unavailable` / confidence below per-type calibrated threshold → typed
  `Fallback` `{ code, decidedBy:'fallback', action }` where action is the
  conservative default: `stalled` → keep-running observation (no auto-kill);
  `safe_retry` unknown → `recovery_required`-equivalent (`no_retry`);
  `wake_needed` ambiguous → `escalate`. Fallback NEVER auto-approves a
  retry/escalation-to-action and never throws.
- G3-FR05 **independent disable flag.** Pinned key
  `decisionRuntime.scheduler` under the `runtimeConfig` feature-stage
  pattern, default `off`, malformed → `off`, absent → zero files/behavior
  change — siblings `contract`/`supervisor` unaffected (parity test).
- G3-FR06 **measured gateway evidence.** A measurement task probes the
  configured gateway (env-indirect credentials per client.js) and writes
  `docs/AI_HANDOFF/inventory/g3-gateway-measurement.{json,md}`:
  availability, p50/p95 latency over a bounded sample, per-call cost field
  recorded as provider-reported value or literal `unknown` — never an
  estimate. Unreachable gateway → recorded `unavailable`, still a valid
  measurement artifact, not a task failure.

## 3. Non-goals (this cycle)

- No G4 Agent VM/IR/DAG; no `resumeContinuation` wiring beyond consuming
  G1 event envelopes.
- No G5 host adapters/parsers/context compiler; scheduler is a library.
- No new model client or endpoint; `unic-decision` transport unchanged.
- No changes to deterministic authorization/safety/verification gates;
  semantic decisions are advisory within registered bounds only.
- No default enablement (`off` default), no claude-code/codex claims,
  no npm publish / version bump, no SQLite.

## 4. Interfaces (frozen this cycle)

```js
// src/decision/runtimeFilter.js — pure
export function classifyRuntimeEvent(event, policy?):
  { action: 'local_transition'|'local_observation'|'local_action'
           |'model_decision'|'escalate'|'ignore',
    priority: 'critical'|'decision'|'progress',
    coalesceKey?: string,   // present only for coalescible progress
    decisionKey?: string,   // registry key when action='model_decision'
    reason: string };

// src/decision/runtimeScheduler.js
export function createScheduler(opts): Scheduler;
// opts: { decideFn?, emitFn?, now?, coalesceWindowMs?, maxQueue?,
//         maxInFlight? } — all injectable; no I/O of its own.
// Scheduler:
//   submit(classifiedItem) -> { accepted:true } | { accepted:false, code }
//   flush() -> Promise<DrainReport>   // process queue through decideFn/emitFn
//   stats() -> { submitted, coalesced, dropped, deferred }
//   close() -> Promise<void>
// Rule: critical items are forwarded to emitFn immediately at flush, never
// counted against maxQueue, never coalesced.

// src/decision/runtimeDecide.js
export function createRuntimeDecider({ client, registry?, now?,
//        confidenceFloor? }): { decide(item): Promise<TypedDecision|Fallback> }
// Fallback: { decidedBy:'fallback', code:
//   'timeout'|'invalid'|'unavailable'|'low_confidence'|'abstained',
//   action: <conservative per decisionKey> }
```

Decision→fallback action map (frozen): `runtime.stall_action.v1` →
`continue_observe`; `runtime.wake_needed.v1` → `escalate`;
`runtime.safe_retry.v1` → `no_retry`.

## 5. Burst / overload semantics (must be tested)

| Scenario | Required semantics |
|---|---|
| 1,000 progress events, same coalesceKey, within window | ≤1 decideFn call after window; `stats().coalesced` ≥999 |
| progress burst interleaved with `failed` terminal | terminal emitted before/with drain; never dropped or starved |
| queue at `maxQueue`, non-critical arrives | `{ accepted:false, code:'queue_full' }`; critical still accepted |
| decideFn timeout | typed Fallback `code:'timeout'`; scheduler alive, continues draining |
| decideFn throws | converted to `code:'invalid'` Fallback; never propagates |
| gateway circuit open (`unavailable`) | `code:'unavailable'` Fallback; no crash loop |
| flag absent | scheduler module usable as library but host wiring instantiates nothing; zero `.ukit/storage` writes |

## 6. Gateway measurement protocol

- Sample: N=20 bounded `requestBatch` probes (healthProbe + minimal typed
  question), record each latency; compute p50/p95; record checkpoint used.
- Cost field: copy provider-reported usage if present in response; else
  literal `unknown`. Owner classification (local/Lava-JEV/near-zero) may be
  cited as context; the measurement file must not invent a number.
- Offline/unreachable → `{ availability:'unavailable', errorClass }`; file
  still written. This satisfies "measured, not assumed".

## 7. Acceptance

- Deterministic filter: known signals produce zero transport calls (spy).
- Burst: terminal events never dropped under 1,000-item coalescing load;
  queue bound enforced; `queue_full` typed.
- Fallback: every failure mode (timeout/invalid/low_confidence/unavailable/
  abstained) yields typed conservative Fallback; zero throws.
- Flag `decisionRuntime.scheduler` pinned, `off` default, malformed → `off`,
  sibling flags unaffected.
- `g3-gateway-measurement.{json,md}` written with real probe data or
  recorded `unavailable`/`unknown` — no fabricated numbers.
- `yarn test` green at wave boundary; reviewer APPROVED/APPROVED-WITH-MINOR.

## 8. Open questions / defaults

- `coalesceWindowMs` default 250 ms, `maxQueue` 256, `maxInFlight` 1
  (serial drain — gateway is a single local model; concurrency adds no
  value). All injectable; calibration deferred to G6 measurement.
- `confidenceFloor` per decisionKey, default 0.6 pending calibration data;
  recorded in SPEC so executors don't re-derive.
- Scheduler emits through `emitFn` (host wiring boundary) — this cycle does
  NOT wire it into supervisor.observe; that is G4/G5's integration point.
  Composition proven by injected fakes.
