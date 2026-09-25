# SPEC — C63 decision-first-runtime G1: event/operation contract (DR-02)

> 2026-09-25. Canonical spec for cycle C63. Scope = queued blueprint
> `queued/decision-first-runtime/PLAN.md` §G1 (line 27) + `SPEC.md` DR-FR02/03/05/07/13,
> narrowed by `inventory/g0-verdict.md`: **omp host surface only**
> (`operation-handle`/`completion-event`/`cancel-operation` tested;
> `resume-continuation` observed). Contract-first: semantics + validation + tests,
> **not** a live runtime. Baseline: package 3.0.8, main @ df7c2ed8.

## 1. Problem

G0 proved omp supports spawn/handle/completion-event/cancel and observed resume.
Before any supervisor (G2) or scheduler (G3) exists, the semantics those later
gates rely on must be frozen and machine-checked: legal operation states and
transitions, the versioned event envelope and its ordering/cursor rules,
continuation registration/consumption, the permission model, retry classes, and
the storage ADR with explicit crash windows. Without this contract, G2+ would
each invent their own state vocabulary and recovery rules.

## 2. Goals

- G1-FR01: a versioned operation state machine (`contractVersion: 1`) with a
  transition table enforced by a pure validator. States:
  `queued → starting → running → {completed | failed | cancel_pending → cancelled}`;
  `running → retry_pending → running` (bounded); any non-terminal state →
  `recovery_required` (terminal-adjacent, explicit reason). Terminal states:
  `completed`, `failed`, `cancelled`. `recovery_required` is not terminal —
  it resolves to exactly one terminal state or stays open; it never silently
  re-enters `running`.
- G1-FR02: a versioned `SemanticEvent` envelope: opaque `eventId`,
  `operationId`, monotonic `seq` per operation, `eventType`, `observedAt`,
  `producerVersion`, `contractVersion`, `privacyClass`, `artifactRefs[]`,
  `safePayload` (bounded, no raw output). Ordering: `seq` is the causal cursor;
  duplicate `eventId` or `seq` → idempotent no-op; gap/future `seq` → typed
  reject `out_of_order`, never a silent reorder.
- G1-FR03: continuation semantics: `Continuation{continuationId, planVersion,
  nodeId, operationId, afterSeq, selector, status, consumptionKey}`.
  Registration MUST be durably recorded before the operation it waits on is
  started (register-before-start invariant). Consumption is idempotent on
  `consumptionKey`; a second delivery of the same event is a no-op.
- G1-FR04: permission model: `sideEffectClass` ∈
  `pure | read_only | idempotent_write | write | network | destructive`.
  Retry classes: `pure`/`read_only`/`idempotent_write` MAY auto-retry under
  bounded attempts + backoff; `write`/`network`/`destructive` and `unknown`
  MUST NOT auto-replay — unsafe retry is rejected by the validator
  (`retry_unsafe`), and post-crash they resolve to `recovery_required`.
- G1-FR05: storage ADR: JSONL event journal + guarded state files is the G1
  prototype (per queued PLAN §2). SQLite is deferred — allowed only after a
  separate ADR proves Node≥20 packaging, SMB/WAL portability, migrations and
  recovery. Crash windows are spelled out per write point (§6).
- G1-FR06: format prototype migration is repeatable: applying migration
  `v0→v1` to the same input N times yields byte-identical output; a corrupted
  or truncated journal line fails closed (typed error, no partial state).
- G1-FR07: `off` default. All new code is inert unless
  `runtimeConfig.decisionRuntime.contract` is enabled (pinned key — no alternates);
  absent flag → zero behavior change, no files written.

## 3. Non-goals (this cycle)

- No G2 owned supervisor / process runner, no G3 scheduler, no Agent VM/IR
  execution, no live event subscription, no host adapters beyond reading the
  G0 capability matrix.
- No SQLite implementation, no migration of existing ledger/memory stores.
- No claude-code/codex claims — they remain `unknown`/`unsupported` per G0;
  the contract is multi-engine *aware* (capability-gated) but omp-scoped.
- No npm publish / version bump.

## 4. Interfaces (frozen this cycle)

```js
// src/core/agentRuntime/contract.js
export const CONTRACT_VERSION = 1;
export const OPERATION_STATES = [/* §2 */];
export const TERMINAL_STATES = ['completed', 'failed', 'cancelled'];
export function validateTransition(prev, next, ctx): { ok: true } | { ok: false, code };
export function validateSemanticEvent(event): { ok: true } | { ok: false, code };
export function validateRetry(sideEffectClass, attempt, policy): { ok: true } | { ok: false, code };
export function isTerminal(state): boolean;

// src/core/agentRuntime/eventStore.js (prototype, flag-gated)
export function appendEvent(dir, event): Promise<{ seq }>;        // JSONL, fsync'd
export function readJournal(dir, operationId): AsyncIterable<SemanticEvent>;
export function migrateJournal(dir, from, to): Promise<{ migrated }>; // repeatable
```

## 5. Permission model

`sideEffectClass` is declared at operation creation and is part of the
validated transition context. Host permission remains authoritative — the
contract never grants execution; it only classifies retry/recovery safety.
`unknown` class defaults to the most conservative bucket (no auto-retry,
crash → `recovery_required`).

## 6. Crash windows (must be documented per write point)

| Write point | Window | Required semantics |
|---|---|---|
| continuation registration (before spawn) | crash after journal append, before state flush | on recovery, continuation exists with `status: registered`; operation absent → continuation marked `orphaned`, never auto-fired |
| event append | crash mid-line | truncated tail line detected on read → discarded + logged; last good `seq` is the cursor |
| transition commit | crash after event append, before state file write | replay derives state from journal; guarded state file is a cache, journal is truth |
| consumption commit | crash after transition, before `consumptionKey` record | re-delivery is idempotent no-op via consumptionKey check |
| migration | crash mid-migration | output written to temp + atomic rename; re-run produces identical result |

## 7. Acceptance

- Validator rejects: invalid transitions, transition cycles that re-enter a
  terminal state, out-of-order/duplicate seq handling per §2, unsafe retry,
  stale-owner/lease-fencing violations (fencing epoch monotonic).
- Migration prototype: N× same input → same output (tested N≥3); corrupt
  fixture fails closed.
- Crash-window table (§6) is implemented as tests where simulatable
  (truncate, kill-between-writes via injected failure hooks).
- Flag absent → no new files created, no behavior change (parity test).
- `yarn test` green at wave boundary.

## 8. Open questions / defaults

- Flag name (confirmed, TASK-004): `decisionRuntime.contract` under the
  existing `runtimeConfig` feature-stage pattern — the stage key is
  `decisionRuntime.contract.stage`, default `off`; absent/malformed resolves
  `off` and never promotes.
- Journal location: `.ukit/storage/agent-runtime/` project-local, created only
  when flag on.
- DF event-store reuse: deferred — G1 owns a minimal journal; merging with
  data-foundation's semantic envelope is a later gate decision (queued PLAN §3
  overlap map).
