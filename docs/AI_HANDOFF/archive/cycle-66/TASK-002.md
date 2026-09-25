# TASK-002 — G4 VM: event-driven engine with durable cursor + idempotent consume

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G4-FR03/04/05/06, §4, §5, §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`createVmEngine({ dir, now?, classifyFn?, startFn?, hooks? })`:
`start` registers cursor+continuations before first node activation;
`deliver` consumes via `consumeContinuation` (idempotent), applies the
deterministic per-node transition table — zero classifyFn calls for
routine known-node events; `resume` replays journals to rebuild state
and marks ambiguous crash windows `recovery_required`. All persistence
through G1 `eventStore` primitives + guarded plan state files under
`agent-runtime/plans/`.

## Target Files

- `src/core/agentRuntime/vmEngine.js` — new module.
- `tests/core/agentRuntime/vmEngine.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | start() on a literal ValidatedPlan (per SPEC §4 shape) → continuations registered before any `startFn` call (spy ordering) | register-before-start structural; plan status `running` | frozen plan fixture + tmp dir |
| 2 | unit | routine sequence: deliver `completed` event → next node activated → terminal COMPLETE | transition order per spec; `classifyFn` spy = 0 calls (no external poll) | 3-node linear plan fixture |
| 3 | edge | duplicate `eventId` re-delivery | `{ consumed:false, code:'duplicate' }` (or equivalent typed no-op); startFn spy unchanged (no second side-effect) | after test-2 state |
| 4 | edge | event with seq < cursor → `out_of_order`; undeclared outcome on non-idempotent node → node+plan `recovery_required` with `recoveryReason`, zero retry | typed code; no replay | seq-fixture + RUN node `sideEffectClass:'write'` |
| 5 | edge | BRANCH node routes on typed `safePayload` field; unknown branch value → `recovery_required` (never guess) | correct dep activation / fail-closed | 4-node plan with BRANCH |
| 6 | edge | cancel mid-plan → dependents `cancelled`, consumed continuations stay consumed; `close()` flushes nothing pending | state fold correct | running plan fixture |
| 7 | edge | `classifyFn` absent + unclassifiable event → ESCALATE path (terminal-record); classifyFn present → its verdict honored | no throw; deterministic | unclassified event fixture |

## Test Files

- `tests/core/agentRuntime/vmEngine.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/vmEngine.test.js
yarn vitest run tests/core/agentRuntime/   # regression over G1 eventStore/contract
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] Routine known-node transitions: classifyFn spy = 0 (no external poll).
- [ ] Idempotent consume proven: duplicate → no second transition/second startFn.
- [ ] Ambiguous/non-idempotent outcome → `recovery_required`, never auto-replay.
- [ ] Journal replay is source of truth; plan state file is a rebuildable cache.
- [ ] No regression in `tests/core/agentRuntime/`; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none) — parallel with TASK-001; consumes the **frozen SPEC §4
  ValidatedPlan shape only** (literal fixtures); MUST NOT import
  `planCompiler.js` so the wave stays disjoint.

## Interfaces

- Consumes: `registerContinuation`, `consumeContinuation`,
  `appendEvent`, `readJournal`, `writeOperationState`,
  `deriveOperationState`, `recoverContinuations` from
  `src/core/agentRuntime/eventStore.js`; `OPERATION_STATES`,
  `isTerminal`, `validateTransition`, `validateSemanticEvent`,
  `validateEventOrder`, `SIDE_EFFECT_CLASSES`, `validateRetry` from
  `contract.js` — all read-only, files unchanged. ValidatedPlan shape
  per `docs/AI_HANDOFF/SPEC.md` §4.
- Produces: `createVmEngine(opts) → VmEngine` with
  `start/deliver/resume/state/close` per SPEC §4 — exercised by
  TASK-003 fault injection; gated by `decisionRuntime.vm` flag wired
  in TASK-004 (this module reads no config itself; wiring is host-side).

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Status: done — all 7 §Test Cases pass (RED: module missing → GREEN).
- RED_OUTPUT: `yarn vitest run tests/core/agentRuntime/vmEngine.test.js` → 1 failed file, 0 tests collected (Cannot find module '../../../src/core/agentRuntime/vmEngine.js').
- Implementation: `src/core/agentRuntime/vmEngine.js` — `createVmEngine({dir,now?,classifyFn?,startFn?,hooks?})` with `start/deliver/resume/state/close`.
- Register-before-start: continuations + cursor persisted to `continuations.jsonl` before first `startFn` (proven by spy reading the file inside startFn).
- No external poll: routine RUN/WAIT_EVENT/BRANCH/COMPLETE transitions use the local outcome table; classifyFn spy = 0 calls (test 2); classifyFn only for unclassifiable events (test 7).
- Idempotent consume: `consumeContinuation` on `consumptionKey`+`eventId`; delivered event journaled BEFORE consumption record so post-crash re-consumption is a no-op; duplicate eventId → `{consumed:false, code:'duplicate'}`, startFn spy unchanged.
- Ordering: `seq <= cursor.lastSeq` with fresh eventId → `out_of_order`; journal seqs stay gap-free (engine activation/transition records occupy seq1-2+ per node).
- recovery_required: undeclared outcome, unknown BRANCH value, non-idempotent crash window, unclassifiable event (ESCALATE) — node+plan fold, `recoveryReason` set, zero retry, never replayed.
- Journal is truth: activation records precede startFn; `resume()` replays journals, suppresses startFn for journaled activations, marks ambiguous non-idempotent nodes recovery_required; `plans/<pi>.json` is rebuildable cache.
- VERIFY: `yarn vitest run tests/core/agentRuntime/vmEngine.test.js` → 7/7 pass; `yarn vitest run tests/core/agentRuntime/` → 101/101 pass, no regression.
- NOTE: does not import planCompiler.js; ValidatedPlan consumed as literal fixtures per SPEC §4. Flag wiring deferred to TASK-004 per interfaces.

---

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 — same as EXECUTOR_MODEL; standing Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override, single-model host C52–C65) recorded.
- VERDICT: APPROVED-WITH-MINOR
- VERIFICATION_RERUN: `yarn vitest run tests/core/agentRuntime/vmEngine.test.js` → 7/7 pass; `yarn vitest run tests/core/agentRuntime/` → 12 files, 130/130 pass (incl. TASK-003 vmFaultInjection 9 tests + flagOffVm) — no regression.
- Review covers post-TASK-003 state (ensureInst rehydration seed, hook forwarding) — fixes verified sound; journal replay stays authoritative, plan file is rebuildable cache.
- Verified in code: register-before-start structural (continuations.jsonl + persist before first activate/startFn); delivered event journaled BEFORE consumeContinuation (crash-safe idempotency); routine transitions never call classifyFn (spy=0 test proven); undeclared outcome / unknown branch / non-idempotent crash window → recovery_required with zero retry; no planCompiler import (wave disjointness kept).
- MINOR (non-blocking): (a) `escalateUnclassified` marks only the first non-queued node recovery_required then breaks — other waiting nodes keep 'running' in node records, covered by `forcedStatus`/`planStatus` but slightly asymmetric on disk; (b) ordering checks in `deliver` run before match resolution, so a stale event routed to a non-running node reports `out_of_order` rather than escalating — defensible, documented behavior; (c) `close()` re-persists all in-memory instances unconditionally — harmless cache rewrite.
- BLOCKING: none.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C66 precedent). Reviewer independently re-ran Verification Commands.
