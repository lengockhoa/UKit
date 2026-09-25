# SPEC — Decision-first agent runtime (queued target design)

> 2026-09-24. Adaptation of nine advisor proposals to current UKit, **not** a description of implemented behavior. See `HANDOFF.md` activation boundary and `PLAN.md` gates. MUST below applies only once the relevant slice is accepted for implementation.

## 1. Problem and evidence

The advisor proposes an event-driven supervisor, local semantic decisions, a small Agent VM, structured events, SQLite, contextual memory and quality gates to avoid repeatedly waking an external LLM during long tools. UKit is currently a Node CLI/installable workspace for Claude Code/Codex/omp, not a general agent host: `src/index/taskRouting.js:1-25,809-837` routes tasks and can call decision shadow; `src/decision/client.js:113-169,191-333` offers typed bounded batches over configured UNIC gateway with circuit-breaker; `src/decision/registry.js:1-12,41-60` registers existing choices. `src/core/runtimeConfig.js:299-301` defaults decision stage off. Installed `template_project/.claude/ukit/runtime/execution-ledger.mjs:16-49,94-102` holds bounded task receipts/Stop policy; `resumable-run.mjs:2-19,35-52` saves compact task continuity. These are **not** a persisted process supervisor or a DAG executor. `src/core/memory/recordStore.js:83-104` already serializes v2 record mutations with a file lock; do not repeat a stale claim that all memory writes are unlocked. Source/tests and live host capability must be rechecked at activation.

## 2. Goals

Increase accepted correct work per external-model wake and wall-clock minute by executing *eligible* known plans from semantic completion events, while preserving safety, source of truth, host permissions, quality, and user-visible progress. Prove savings against a versioned baseline rather than treating fewer calls as inherently better.

## 3. Non-goals

No replacement for Claude/Codex/omp host loops unless supported integration is proven; no background daemon or perpetual polling; no universal shell retry or exactly-once OS side effects; no wholesale migration of memory/observability to SQLite; no second router, memory store, quality gate or telemetry writer; no automatic deletion/approval/security bypass; no promise of free compute or actual provider token counts without provider evidence.

## 4. User journeys

An ordinary fast task still runs through the current route and verification. An opted-in, explicitly supported long operation gets an operation handle, bounded status, durable completion event and continuation, so a subsequent known branch can proceed without routine model polling. Unsupported hosts remain on their original behavior with a clear diagnostic. Crash/restart either safely resumes or reports unknown/needs-review; it never silently repeats a mutating command.

## 5. Functional requirements and invariants

- DR-FR01: capability probe declares which host/adapter can create/poll/cancel OS operations, receive completion events and resume a task; `unknown` is not `supported`. Existing host permissions remain authoritative.
- DR-FR02: one versioned operation/event envelope: opaque IDs, project/task/session refs when verified, source/attempt, causal cursor/sequence, state, timestamps, schema/producer version, privacy class, artifact refs, completeness. Raw output stays outside semantic records. Deduplicate by event/continuation key.
- DR-FR03: operation statuses distinguish `queued`, `starting`, `running`, `cancel_pending`, `retry_pending`, `completed`, `failed`, `cancelled`, `unknown/recovery_required`. Liveness/progress/stall are separate observations, not fabricated terminal states; transition table is checked. Never infer death from silence alone.
- DR-FR04: supervision owns only processes it actually starts. It streams output to bounded artifact files, uses process-group/descendant policy where supported, timeout/cancel/kill escalation, resource and output caps, and restart reconciliation. Promotion changes *caller waiting semantics*, not an existing OS process. No hook-hot-path sync filesystem under deadline; no per-tick DB writes.
- DR-FR05: conservative retry classes: pure/read-only and explicitly idempotent allowed under bounded attempts/backoff; unknown/write/network/destructive commands require explicit host permission and no automatic replay. An idempotency key limits logical duplicates but cannot make arbitrary side effects exactly once.
- DR-FR06: minimal versioned execution IR v1: `RUN`, `WAIT_EVENT`, `BRANCH`, `COMPLETE`, `ESCALATE`; dependencies, retries and cancellation are validated node metadata/runtime semantics, not extra opcodes until proven necessary. Reject cycles, missing refs, invalid event selectors, unbounded retries/timeouts, permission escalation and unsupported operations. Do not execute model-authored shell text without existing host approval.
- DR-FR07: durable continuation registers before operation starts, records the event cursor, and consumes persisted completion using a transactional/idempotent resume key. Event delivery may be at least once; *logical state transitions* must be idempotent. Reconcile crash windows explicitly, fail closed to recovery_required for ambiguous non-idempotent effects.
- DR-FR08: extend existing `src/decision/*` only for genuinely ambiguous registered decisions (candidate-bounded progress, wake, safe retry, importance); deterministic filter first, then local decision, then evidence/escalation. Validate schema, deadline, confidence calibration, fallback, feature stages and host constraints. `unic-decision` is a configured gateway model, not necessarily on-device/free; measure price/latency/availability and leakage boundaries before claiming local-cost savings. No fixed confidence thresholds without calibration.
- DR-FR09: scheduler coalesces redundant progress and bounds queues/batches; never drops terminal, failure, permission or user-input-required events. Priority must protect correctness under CPU pressure. No external wake on heartbeat alone.
- DR-FR10: start with generic shell and one workflow-relevant parser (Git or test runner chosen by measured usage). Parser output is bounded semantic observation with raw artifact ref and no invented PASS. Unknown formats fall back to generic shell. Add Pytest/Ruff/Mypy/npm only where supported workloads justify it; UKit itself uses Vitest/Yarn.
- DR-FR11: context compiler consumes existing source index/route, verified task state, selected evidence and memory via the existing eligible-read policy, with hard byte/token budget and source/age/omission labels. No separate durable memory engine here; coordinate `queued/ukit-memory`. FTS/vector/index schema is an optional measured branch.
- DR-FR12: completion gate reuses existing verification contracts and ledger; deterministic failed checks or unmet requirements prevent PASS even if local reviewer says PASS. Record tests not run/unknowns. A model can request more evidence/escalation, never override security or required verification.
- DR-FR13: persistence architecture is conditional: reuse existing project-local storage and run/ledger ownership; small artifact metadata and append semantic events can start with JSONL+guarded state. SQLite requires a separate ADR proving Node>=20 packaging, host/SMB/WAL portability, migrations, backup, uninstall, recovery and perf. Never apply advisor schema `06` verbatim before state, transaction and lease semantics are settled.
- DR-FR14: observable metrics distinguish external requests and provider-reported tokens from estimates/unknown; define cohort, denominator, visibility, baseline, latency, false completion, corrections, CPU/heap/disk. Pre-register non-inferiority quality floor, independent review and off→shadow→canary/default with kill switch before optimization.

## 6. Ownership and components

Existing owners: route/contract (`src/index/taskRouting.js`, `src/core/executionContracts.js` and installed route mirror), decision (`src/decision/*`), continuity (`resumable-run.mjs`), completion (`execution-ledger.mjs`), memory (`src/core/memory/*`), diagnostics (`queued/data-foundation`). An optional new supervisor and IR live under a separately opted-in executable module after DR-00 capability proof. No existing host command is assumed interceptable. Source-to-installed duplication is governed by parity/manifest tests.

## 7. Data model / ordering contract

Canonical logical `Operation` has `operationId`, `taskId`, `planId?`, `planVersion?`, `attempt`, `state`, `sideEffectClass`, `ownerInstance`, `leaseEpoch?`, `artifactRefs[]`, `createdAt/updatedAt`, `lastEventSeq`, `recoveryReason?`. `SemanticEvent` has opaque `eventId`, `operationId`, `seq`, `eventType`, `observedAt`, `producerVersion`, `safePayload`, `artifactRefs[]`. `Continuation` has `continuationId`, `planVersion`, `nodeId`, `operationId`, `afterSeq`, `selector`, `status`, `consumptionKey`. Store `register continuation + cursor` before spawn; commit `event + transition + consumption` atomically **where supported** or journal/replay with explicit uncertainty. For multiworker leases, require monotonically increasing fencing epoch and reject stale owner writes; defer multiworker if no atomic fencing primitive. Wall time is diagnostic; sequence and causal refs control event consumption.

## 8. Interfaces (target, not current APIs)

`probeExecutionCapabilities(host): CapabilityReport`; `startOwnedOperation(spec, policy): Promise<OperationHandle|Unsupported>`; `observeOperation(handle): AsyncIterable<SemanticEvent>`; `cancelOwnedOperation(handle, reason): Promise<CancelResult>`; `compilePlan(ir, hostCapabilities, permissionPolicy): ValidatedPlan|Errors`; `resumeContinuation(event, continuation): TransitionResult`; `classifyRuntimeDecision(request): TypedDecision|Fallback`. These are proposal signatures for interface alignment; the activation planner must assign concrete owner/export paths and freeze versioned types before `ready`. No direct model-to-shell execution bridge is implied.

## 9. User-visible behavior

Default remains current one-command `ukit install` and natural-language work. Feature disabled by default until tests prove host support and measured net value; unsupported returns informative fallback, not a degraded silent promise. Operation progress status is concise and honest; a long silent but live process stays live. Opt-in canary can be disabled without losing pending operation truth or owner files.

## 10. Edge cases

Host cannot supply events; PID reuse; process exited during crash; completion arrives before/after subscription; duplicated/reordered event; lease expiry during output; huge/binary output and ENOSPC; cancelled parent with descendants; race at promotion threshold; checkpoint invalidated by source/config change; malformed adapter output; transient decision gateway failure; non-idempotent retry; path/symlink traversal; OS/network FS lock semantics; secret-shaped output; host permission denial.

## 11. Test matrix

G0: host capability and source↔mirror/owner inventory, baseline benchmark and missingness. G1: legal transitions, migration/corruption, artifact/hash/retention, redaction, crash matrix. G2: silent-live and stalled fixtures, timeout/cancel/descendants, foreground→handle threshold, restart with orphan/unknown and bounded idle I/O. G3: decision invalid/timeout/low confidence and burst coalescing; high priority survives pressure. G4: DAG invalid/duplicate/out-of-order/cancel/crash at registration/spawn/event/consume boundaries, side-effect replay barrier. G5: adapter parsing/fallback and bounded context quality. G6: deterministic failed check blocks completion, controlled A/B and rollback. Each blueprint has its own cases, test location and gate in `tasks/`.

## 12. Acceptance

Opt-in reference path (on a supported host) compiles and runs a small multi-node plan with long operation, persisted event, one logical continuation transition, no *routine* external-model poll between known nodes, and an honest terminal or recovery-required state after injected crashes. Security and required verification remain unchanged. Demonstrated quality is non-inferior on pre-registered cases and external-wake/elapsed/resources are reported with uncertainty. Unsupported hosts fail safe without behavior change. A missing capability or measurement is not success.

## 13. Migration / deployment / rollback

No migration of existing ledger/memory by default. New event store is versioned and additive behind `off/shadow/canary`; write owner, cleanup and rollback semantics must be reviewed before installation. Shadow cannot spawn side-effecting duplicate commands; use recorded events/synthetic replay only. Canary uses opt-in isolated workload. Rollback disables new launches and drains/marks pending operations explicitly; do not delete persistent state or silently resume under old policy. If SQLite chosen, test migrations from empty/prior version and backup/restore including network filesystem; do not enable WAL on SMB by assumption.

## 14. Open questions / conservative defaults

Host process ownership/API unknown → probe; no interception. Local decision price unknown → measure configured gateway; no “free” claim. Project identity conflict → defer to memory W1; use verified project-local identity, no basename joins. Storage undecided → bounded existing-file prototype before SQLite ADR. Exactly-once impossible for arbitrary effects → at-least-once events with idempotent logical transitions and side-effect quarantine. Plan size → 3–5 nodes first; grow after crash tests. Parser choice → usage-baseline, not Pytest by default. Heartbeat interval/timeout/confidence and quality tolerance → calibrated from host workload; no advisor numbers as defaults.

## 15. Review checklist

Verify overlap with current pstack M07 decision/ledger and queued memory/data foundation; distinguish proposal from shipped code; test host feasibility before DB/VM; keep security/permission authority, no shell auto-retry of unknown effects; prove event ordering and recovery; exercise release parity on actual source changes; do not overwrite live handoff; do not equate model-confidence with correctness or reduced calls with quality.
