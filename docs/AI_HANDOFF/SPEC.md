# SPEC — C66 decision-first-runtime G4: VM vertical slice (DR-06)

> 2026-09-25. Canonical spec for cycle C66. Scope = queued blueprint
> `queued/decision-first-runtime/PLAN.md` §G4 (line 30) + `SPEC.md`
> DR-FR06/07, narrowed by `inventory/g0-verdict.md`: **omp host surface
> only**. Builds on G1–G3 on main @ 1b722c1f: `src/core/agentRuntime/`
> (contract.js, eventStore.js, supervisor.js, recovery.js, artifacts.js,
> liveness.js) and `src/decision/` (runtimeFilter.js, runtimeScheduler.js,
> runtimeDecide.js, client/registry). Baseline: package 3.0.8.

## 1. Problem

G1–G3 supply the event contract, durable journal/continuations, an
owned-process supervisor and a deterministic-first decision scheduler —
but nothing yet *executes a multi-node plan* against those primitives.
G4 proves the thin vertical slice: a small validated DAG is compiled,
driven purely by delivered semantic events, resumes after crash via a
durable cursor, and consumes continuations idempotently. Routine
known-node transitions require **zero** external-model wakes; ambiguous
outcomes of side-effecting nodes fail closed to `recovery_required`,
never to replay.

## 2. Goals

- G4-FR01 **minimal IR v1.** Frozen opcode set: `RUN`, `WAIT_EVENT`,
  `BRANCH`, `COMPLETE`, `ESCALATE`. Node metadata carries dependencies,
  retry policy (`{ sideEffectClass, maxAttempts, backoffMs }`), event
  selector and `timeoutMs`; no new opcodes until a demonstrated workflow
  requires one.
- G4-FR02 **compiler.** `compilePlan(ir)` validates and freezes a plan:
  rejects cycles, missing dep/branch refs, invalid event selectors,
  unbounded retries/timeouts, unknown opcodes/side-effect classes,
  permission-escalating RUN specs, and plans over the node bound
  (`maxNodes` default 8; slice fixtures use 3–5 nodes). Output is an
  immutable `ValidatedPlan` with topological `entryNodes`/`readyWhen`
  index — never the raw IR.
- G4-FR03 **durable cursor/continuation.** A `PlanInstance` records
  `planInstanceId`, `planVersion` (content hash), per-node `nodeState`,
  `cursor` (last consumed journal `seq` per operation) and
  `consumptionKey`s. Cursor + continuation registration happen
  **before** the node's operation can start (structural — module
  exposes no "start without register" path), reusing G1
  `registerContinuation`/`consumeContinuation`.
- G4-FR04 **idempotent logical consume.** Event delivery is at-least-
  once; logical node transitions are exactly-once in effect:
  duplicate delivery of the same `eventId`/`consumptionKey` is a no-op,
  out-of-order delivery below cursor is ignored, ahead-of-cursor is
  deferred per ordering contract. No consumed continuation ever fires a
  second node transition or second side-effecting action.
- G4-FR05 **routine transitions need no external poll.** Advancing
  `completed`-event → next known node, `BRANCH` on typed event fields,
  `COMPLETE`/`ESCALATE` are all local deterministic transitions — a
  spy proves zero `decideFn`/transport/model calls for them. The G3
  scheduler is consulted only for items the IR itself cannot classify
  (injected `classifyFn` seam; absent → `escalate`).
- G4-FR06 **ambiguous side-effects → `recovery_required`.** An event
  outcome not in the node's declared transition table for a
  non-idempotent `sideEffectClass`, a consumed event whose operation
  state is `unknown`, or any crash-window ambiguity resolves the node —
  and plan — to `recovery_required` with `recoveryReason`, never
  auto-replay. `recovery_required` reuses the G1 contract semantics
  (reachable from any non-terminal state, resolves to exactly one
  terminal state, never re-enters `running`).
- G4-FR07 **off default, independently disableable.** Pinned key
  `decisionRuntime.vm` under the `runtimeConfig` feature-stage pattern,
  default `off`, malformed → `off`, absent → zero
  `.ukit/storage/agent-runtime/` writes; siblings
  `contract`/`supervisor`/`scheduler` unaffected (parity test).

## 3. Non-goals (this cycle)

- No G5 host adapters/parsers/context compiler; VM consumes typed
  `SemanticEvent`s only.
- No G6 optimization/caller-wait promotion; no external-wake metrics
  claims beyond the spy-proven "routine transition = no poll" invariant.
- No generic workflow language, loops, sub-plans, parallelism beyond
  the DAG's independent branches; no dynamic IR rewriting.
- No SQLite; persistence reuses G1 JSONL journal + guarded state files
  under `.ukit/storage/agent-runtime/plans/`.
- No claude-code/codex claims (omp-scoped per G0), no default
  enablement, no npm publish/version bump.

## 4. Interfaces (frozen this cycle)

```js
// src/core/agentRuntime/planCompiler.js — pure
export function compilePlan(ir, opts = {}):
  { ok:true, plan: ValidatedPlan } | { ok:false, errors: CompileError[] };
// ValidatedPlan: { planVersion /* content hash */, nodes: Map<id,Node>,
//   entryNodes: [id], order: [id] /* topological */ } — frozen.
// Node: { id, op:'RUN'|'WAIT_EVENT'|'BRANCH'|'COMPLETE'|'ESCALATE',
//   deps:[id], retry?:{ sideEffectClass, maxAttempts, backoffMs },
//   selector?:{ eventType, op?, fields? }, timeoutMs?, spec? /* RUN */,
//   branches?: { [value]: nodeId } /* BRANCH */ }
// opts: { maxNodes?: 8, allowedOps? } — bound is enforced.

// src/core/agentRuntime/vmEngine.js
export function createVmEngine({ dir, now?, classifyFn?, startFn?,
//        hooks? }): VmEngine;
// VmEngine:
//   start(plan, opts) -> { planInstanceId } | { unsupported, code }
//     // registers cursor+continuations BEFORE first node activation
//   deliver(event) -> { consumed:true, transitions:[...] }
//                   | { consumed:false, code:'duplicate'|'out_of_order'|... }
//   resume(planInstanceId) -> ResumeReport  // post-crash: replay journal
//     // cursor, mark ambiguous nodes recovery_required
//   state(planInstanceId) -> PlanInstanceState
//   close() -> Promise<void>
// PlanInstanceState: { planInstanceId, planVersion, status:
//   'running'|'completed'|'failed'|'recovery_required'|'cancelled',
//   nodes: { [id]: { state, attempt, lastEventSeq } }, cursor,
//   recoveryReason? }
```

Node states reuse G1 `OPERATION_STATES` semantics per node
(`queued|starting|running|completed|failed|recovery_required|cancelled`);
plan status is the fold of node states. `startFn` is the G2-supervisor
seam (injected — no direct spawn here); `classifyFn` is the G3-filter
seam (injected; absent → any unclassifiable event → `ESCALATE`).

## 5. Fault / ordering matrix (must be tested)

| Scenario | Required semantics |
|---|---|
| duplicate event delivery (same `eventId`) | second consume is a no-op; zero second side-effects (startFn spy = 1) |
| out-of-order event (seq < cursor) | `{ consumed:false, code:'out_of_order' }`; state unchanged |
| crash after continuation registered, before event | `resume()` marks node `queued`/`waiting` — not replayed, not lost |
| crash after event appended, before consume commit | `resume()` re-consumes idempotently via `consumptionKey`; one transition |
| crash after consume, before state file write | `resume()` derives node state from journal replay (journal is truth) |
| event outcome undeclared for non-idempotent node | node+plan → `recovery_required`, `recoveryReason` set; no retry |
| 3–5-node linear + 1-branch plan, all routine events | completes with zero classifyFn/decideFn calls (spy = 0) |
| cancel mid-plan | dependent nodes `cancelled`; consumed continuations stay consumed |
| flag absent/malformed | stage `off`; zero plan dirs, zero journals written |

## 6. Persistence layout

`.ukit/storage/agent-runtime/plans/<planInstanceId>.json` (guarded state,
cache only) + per-operation journals/continuations reuse G1
`eventStore` layout (`events/`, `state/`, `continuations.jsonl`,
`consumptions.jsonl`). Journal replay is authoritative; state file is
rebuildable via `resume()`. Created only when `decisionRuntime.vm` ≠ off.

## 7. Acceptance

- Compiler rejects every invalid-plan row in §5 fixtures with typed
  errors; accepts a 3–5-node DAG and emits frozen ValidatedPlan.
- Routine 3–5-node plan completes end-to-end with **zero** external
  classifyFn calls (spy-proven); transitions match expected order.
- Full §5 fault matrix passes: dup/out-of-order no-ops, crash windows
  recover or fail closed, ambiguous side-effect → `recovery_required`,
  never a second side-effecting start.
- Flag `decisionRuntime.vm` pinned, `off` default, malformed → `off`,
  siblings unaffected; absent → zero files.
- `yarn test` green at wave boundary; reviewer APPROVED /
  APPROVED-WITH-MINOR per task.

## 8. Open questions / defaults

- `maxNodes` default 8 (slice fixtures 3–5); `maxAttempts` default 1,
  hard ceiling 3 for `AUTO_RETRYABLE` classes only — mirrors G1
  `validateRetry`.
- `BRANCH` keys on typed `safePayload` fields only (eventType +
  explicit field path); no arbitrary expressions.
- Plan instance state file is a cache; resume-from-journal is the
  recovery source of truth (mirrors G1 `deriveOperationState`).
- ESCALATE node semantics this cycle: terminal-record + status
  `recovery_required`/`escalated` — host wiring (scheduler.emitFn)
  deferred to G5.
