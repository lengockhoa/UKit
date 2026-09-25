# PLAN — C63 decision-first-runtime G1 (DR-02 event/operation contract)

## 1. Intent and scope

Freeze the versioned operation/event/continuation contract that G2+ depends on:
state machine + transition validator, event envelope with seq/cursor ordering,
register-before-start continuation semantics, side-effect/permission classes,
unsafe-retry rejection, JSONL+guarded-files storage prototype with documented
crash windows, and a repeatable format-migration prototype. Contract-first —
no live runtime, no supervisor, no scheduler, no VM. Scoped to the omp host
surface per `inventory/g0-verdict.md` (claude-code `operation-handle: unknown`,
codex `completion-event: unsupported`). `off` default: absent flag → zero
behavior change. Baseline: package 3.0.8, main @ df7c2ed8.

## 2. Approach and file ownership

New module `src/core/agentRuntime/` (contract.js, eventStore.js, journal
migration helper) + `tests/core/agentRuntime/`. Flag plumbed through existing
`src/core/runtimeConfig.js` feature-stage pattern (default `off`). No shipped
mirror changes this cycle (contract is source-side; installed-mirror parity
arrives with G2 when a runtime actually ships). Storage ADR recorded in SPEC §5-6;
SQLite deferred pending separate ADR.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 (contract validator: states/transitions/envelope/ordering/permission/retry) + TASK-002 (contract tests: happy + edge matrix incl. unsafe retry, cycles, out-of-order) | TASK-001 owns `src/core/agentRuntime/contract.js`; TASK-002 owns `tests/core/agentRuntime/contract.test.js` — disjoint dirs, parallel-safe |
| W2 | TASK-003 (JSONL journal + guarded state + migration prototype + crash-window tests) + TASK-004 (flag wiring `off` default + no-op parity test + SPEC/ADR finalization) | TASK-003 owns `eventStore.js` + `eventStore.test.js`; TASK-004 owns `runtimeConfig.js` diff + `flagOff.test.js` + docs — disjoint |

W2 depends on W1 interfaces (contract.js exports consumed by eventStore).

## 4. Test plan (TDD)

Each task: ≥1 happy + ≥2 distinct edge cases, named test files, RED→GREEN with
real RED_OUTPUT. Test selection per RULES.md: new `src/core/agentRuntime/*` has
no tests-map entry → path convention `tests/core/agentRuntime/`; floor
`yarn test:release-core` if selection ever resolves empty. Full `yarn test` at
wave boundary. Lint/typecheck: N/A (no scripts in package.json).

Fault/edge matrix (G1): invalid transition, terminal re-entry, duplicate
eventId, out-of-order/future seq, seq gap, unsafe retry class, unknown
side-effect class, stale fencing epoch, corrupt/truncated journal line,
migration repeatability (N≥3 identical), crash-between-writes (injected
failure), flag-absent no-op.

## 5. Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/contract.test.js
yarn vitest run tests/core/agentRuntime/eventStore.test.js tests/core/agentRuntime/flagOff.test.js
yarn test   # wave boundary
```

## 6. Acceptance criteria

- Validator rejects invalid transitions/cycles/unsafe retry/out-of-order per
  SPEC §2, §4-5; all rejects are typed (`{ ok:false, code }`), never throws on
  malformed input.
- Continuation register-before-start invariant enforced and tested.
- Crash-window table (SPEC §6) covered by tests where simulatable.
- Migration prototype repeatable: N× same input → identical output; corrupt
  input fails closed.
- Flag absent → no files written, no behavior change (parity test green).
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C62 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = G1 only (no G2/G3/VM); omp-scoped per G0; off default;
waves ≤2 parallel with disjoint file ownership; every task has happy + ≥2
distinct edges + test files + verification commands; override block present.

## Plan Review

REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · VERDICT: **APPROVED-WITH-MINOR**

Coverage confirmed: SPEC §2 freezes state machine (incl. `recovery_required`
non-terminal rule), versioned event envelope with seq-cursor ordering and
idempotent dedup, register-before-start + consumptionKey continuation
semantics, six-class permission model with unsafe-retry rejection, JSONL +
guarded-files storage ADR with per-write-point crash-window table (§6),
repeatable migration (N≥3, fail-closed), and `off` default. Waves ≤2 parallel
with disjoint file ownership; W2→W1 interface dependency is real and stated.
Verification commands runnable (`vitest`, `test:release-core` floor exist in
package.json). No live-runtime scope creep. Model-Tier Guard Override present
with human approval.

Minor findings (non-blocking):
1. `recovery_required` resolution paths (→ terminal, never re-enter `running`)
   are specified in SPEC §2 but have no explicit test case in TASK-002's
   matrix — executor should add one.
2. Fencing-epoch/`stale_owner` is required by SPEC §7 and TASK-002 case 9 but
   absent from the frozen §4 signatures — TASK-001 must define where epoch
   lives (transition ctx) during implementation.
3. TASK-002 depends on TASK-001 within the same wave; RED-then-GREEN is
   documented and acceptable, but reviewers must not run TASK-002's
   verification before contract.js lands.
4. Flag key path still "or agreed flag" (SPEC §8) — TASK-004 must pin the
   exact key (`decisionRuntime.contract` under the existing stage pattern)
   and update SPEC wording to match.
