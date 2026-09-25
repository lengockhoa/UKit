# PLAN — C66 decision-first-runtime G4 (DR-06 VM vertical slice)

## 1. Intent and scope

Implement the G4 Agent-VM vertical slice on top of G1
contract/eventStore, G2 supervisor and G3 decision scheduling: a
compiler for a minimal DAG IR (`RUN`, `WAIT_EVENT`, `BRANCH`,
`COMPLETE`, `ESCALATE`), a durable plan cursor/continuation layer
reusing the G1 journal, and an event-driven VM engine whose routine
known-node transitions need **zero** external-model polls and whose
ambiguous side-effects fail closed to `recovery_required`. Idempotent
logical consume: duplicated or out-of-order delivery is a no-op; crash
injection at register/event/consume/state boundaries recovers or fails
closed — never a second side-effecting action. omp host surface only
per `inventory/g0-verdict.md`. `off` default via pinned flag
`decisionRuntime.vm`. Baseline: package 3.0.8, main @ 1b722c1f.
Non-goals per SPEC §3: no G5 adapters, no G6 optimization, no generic
workflow language, no SQLite, no default enablement.

## 2. Approach and file ownership

New modules under `src/core/agentRuntime/` beside G1/G2 files; no
changes to existing G1–G3 modules except the one-line flag addition:

- `planCompiler.js` — pure `compilePlan`: IR v1 validation (cycles,
  refs, selectors, retry bounds, opcode whitelist, `maxNodes` default 8)
  → frozen `ValidatedPlan` (content-hash `planVersion`, topo order,
  dep index). No I/O, no config.
- `vmEngine.js` — `createVmEngine({ dir, now?, classifyFn?, startFn?,
  hooks? })`: `start` registers cursor + continuations via
  `registerContinuation` **before** activating the first node
  (structural — no unregistered start path); `deliver` consumes via
  `consumeContinuation` (idempotent on `consumptionKey`/`eventId`),
  applies deterministic transition table; `resume` replays journals to
  rebuild cursor and marks ambiguous windows `recovery_required`;
  `state`/`close`. `startFn` is the injected G2 seam (never a direct
  spawn); `classifyFn` is the injected G3 seam (absent → unclassifiable
  → `ESCALATE`).
- `runtimeConfig.js` — add `decisionRuntime.vm` stage (default `off`)
  in the existing per-key validation loop beside
  `contract`/`supervisor`/`scheduler`.
- Plan state files under `.ukit/storage/agent-runtime/plans/` —
  guarded cache; journal replay remains truth (G1 layout reused).

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 (planCompiler.js: IR v1 validation, frozen ValidatedPlan, topo order, bound enforcement) + TASK-002 (vmEngine.js: start/deliver/resume/state, idempotent consume, deterministic transitions, recovery_required policy) | TASK-001 owns `src/core/agentRuntime/planCompiler.js` + `tests/core/agentRuntime/planCompiler.test.js`; TASK-002 owns `src/core/agentRuntime/vmEngine.js` + `tests/core/agentRuntime/vmEngine.test.js` — disjoint files, parallel-safe: TASK-002 consumes only the frozen `ValidatedPlan` shape in SPEC §4 and builds plan fixtures literally; it does NOT import planCompiler |
| W2 | TASK-003 (fault-injection suite: dup/out-of-order/crash-window matrix over a real compiled+started plan) + TASK-004 (`decisionRuntime.vm` flag wiring + parity test) | TASK-003 owns `tests/core/agentRuntime/vmFaultInjection.test.js` only (consumes W1 modules + frozen interfaces — runs after W1 merges); TASK-004 owns `src/core/runtimeConfig.js` diff + `tests/core/agentRuntime/flagOffVm.test.js` — disjoint |

W2 ordering: TASK-004 is code-independent of W1 (flag + parity fixtures
use `buildDefaultRuntimeConfig`) and may run in parallel with W1; it is
placed in W2 purely to keep the wave table ≤2. TASK-003 strictly
depends on TASK-001+TASK-002 landing (it exercises the real composed
path — this is the crash-injection pass, not a mock).

## 4. Test plan (TDD)

Each task: ≥1 happy + ≥2 distinct edges, named test files, RED→GREEN
with real `RED_OUTPUT`. Location: `tests/core/agentRuntime/` (G1/G2
convention). Full `yarn test` at wave boundary. Lint/typecheck: N/A
(no scripts). Injectable `now`/`startFn`/`classifyFn`/`hooks` — no
real sleeps >50 ms; crash windows driven by injected `hooks`
(`beforeWrite`, `afterEventAppend`, `beforeConsumeCommit`) exactly as
G1 `eventStore` exposes them.

G4 fault matrix (SPEC §5): duplicate `eventId` → second consume no-op
(startFn spy = 1); seq < cursor → `out_of_order`; crash after
continuation-registration-before-event → node waiting, not lost;
crash after event-append-before-consume → idempotent re-consume via
`consumptionKey`; crash after consume-before-state-write → journal
replay derives state; undeclared outcome on non-idempotent node →
`recovery_required`, zero retry; routine 3–5-node plan → classifyFn
spy = 0 calls; cancel mid-plan → dependents cancelled, consumptions
stick; flag absent/malformed → `off`, zero plan dirs.

## 5. Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/planCompiler.test.js tests/core/agentRuntime/vmEngine.test.js
yarn vitest run tests/core/agentRuntime/vmFaultInjection.test.js tests/core/agentRuntime/flagOffVm.test.js
yarn vitest run tests/core/agentRuntime/ tests/decision/   # regression over G1–G3
yarn test   # wave boundary
```

## 6. Acceptance criteria

- Compiler: every §5 invalid-plan row rejected with typed errors;
  3–5-node DAG → frozen ValidatedPlan with stable content-hash
  `planVersion`; `maxNodes` enforced.
- Routine transitions: a 3–5-node plan (linear + 1 BRANCH) completes
  end-to-end through `deliver` with **zero** classifyFn/decideFn calls
  (spy-verified); transition order matches spec.
- Idempotent consume: duplicate and out-of-order deliveries are typed
  no-ops; no consumed continuation fires a second transition or a
  second side-effecting `startFn`.
- Crash windows: every SPEC §5 row recovers via `resume()` or fails
  closed to `recovery_required` — never silently replays a
  non-idempotent action.
- Flag `decisionRuntime.vm` pinned single key, `off` default,
  malformed → `off`; `contract`/`supervisor`/`scheduler` unaffected;
  absent → zero `.ukit/storage/agent-runtime/` writes.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C65 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = G4 only (no G5 adapters/G6 optimization); omp-scoped
per G0; tiny IR (5 frozen opcodes, widen only on demonstrated need);
register-before-start structural; consume idempotent (dup/OOO no-ops,
spy-proven no second side-effect); ambiguous side-effect →
`recovery_required` not replay; `off` default via pinned
`decisionRuntime.vm`; waves ≤2 parallel with disjoint file ownership
(TASK-002 parallel-safe via frozen SPEC §4 ValidatedPlan shape;
TASK-003 deliberately serial — it is the real crash-injection pass);
every task has happy + ≥2 distinct edges + test files + verification
commands; override block present.

## Plan Review

REVIEWER_MODEL: devin/swe-2 · REVIEW_TARGET_TYPE: plan · 2026-09-25

VERDICT: **Approved**

Coverage: all DR-06 elements present — compiler (TASK-001/FR02),
3–5-node DAG fixtures, durable cursor + register-before-start
(FR03), idempotent consume with dup/out-of-order typed no-ops
(FR04), zero-poll routine transitions spy-proven (FR05),
`recovery_required` fail-closed policy (FR06), full §5
crash-injection matrix owned by TASK-003 over the real composed
path, and `decisionRuntime.vm` off-default + parity (TASK-004/FR07).
Wave table is sound: TASK-001∥TASK-002 disjoint files; TASK-002
consumes only the frozen SPEC §4 ValidatedPlan shape; TASK-003
correctly serialized after W1 (it is the real crash-injection
gate); TASK-004 code-independent, W2 placement is bookkeeping
only. Acceptance criteria are testable per task (typed error
codes, spy counts, ENOENT assertions); Verification Commands are
runnable vitest invocations matching the G1–G3 convention.
Model-Tier Guard Override present and justified (single-model
host, standing C52–C65 override).

Minor findings (non-blocking):
1. TASK-002 builds ValidatedPlan fixtures literally and must not
   import planCompiler — drift risk is real but intentionally
   closed by TASK-003 exercising the real `compilePlan` output;
   acceptable as designed.
2. SPEC §5 row 3 uses node state `waiting`, which is not in the
   OPERATION_STATES list quoted in SPEC §4
   (`queued|starting|running|…`); TASK-003 test 2 hedges with
   `waiting/queued`. Executor should map to an existing G1 state
   (likely `queued`) rather than introduce a new one.
3. Crash-window hook names (`beforeWrite`, `afterEventAppend`,
   `beforeConsumeCommit`) are asserted as "exposed by G1
   eventStore" — executor must verify actual hook names in
   `eventStore.js` before writing TASK-002/TASK-003 fixtures.

No blocking issues found.
