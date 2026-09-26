# TASK-008 — agentRuntime instrumentation: execution/tool/model/verification spans

- Status: `pending_review`
- Size: `L`
- Wave: `4`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR07, DF-FR08 resource provenance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit real spans from `src/core/agentRuntime/` — `execution.*` span per run
(supervisor entry/exit), `tool.*` spans per tool call (adapters.js),
`model.*` records per model attempt with DF-FR08 resource provenance
(PROVIDER/LOCAL_TOKENIZER/ESTIMATED/UNKNOWN), `verification.completed`
per gate — all linked by one trace_id with parent_span_id wiring and
`execution_id`/`agent_id` populated.

## Target Files

- `src/core/agentRuntime/supervisor.js` — root `execution.started/completed/failed/blocked` span; trace_id generation per run; propagate span ctx to children.
- `src/core/agentRuntime/adapters.js` — `tool.started/completed/failed` child spans per invocation.
- `src/core/agentRuntime/diagnostics.js` — model attempt records + `verification.completed` (outcome, duration, reason_code) at the gate points it already instruments.

## Progress

- 2026-09-26T12:25:00+07:00 · milestone: green — instrumentation suite 9/9, agentRuntime 262/262, observability 495+2env · last-green: instrumentation.test.js 9/9 + agentRuntime suite 262/262 · files: src/core/agentRuntime/telemetry.js, src/core/agentRuntime/supervisor.js, src/core/agentRuntime/adapters.js, src/core/agentRuntime/diagnostics.js, tests/core/agentRuntime/instrumentation.test.js, docs/AI_HANDOFF/tasks/TASK-008.md · drift: telemetry.js NEW — span-context convention ({trace_id,span_id,parent_span_id,execution_id,agent_id,nowNs}) shared by supervisor/adapters/diagnostics emit sites; no production caller exists in-repo for model.* (runtime has no model seam), so diagnostics hosts the emit helpers per task target line.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | stubbed runtime run → execution.completed root + tool.completed + model.completed children | one trace_id; parent_span_id resolves to real parent spans; duration>0 on completed spans | recorder spy + fake run |
| 2 | edge-host-blind | model attempt without provider usage | `payload.resource={value:null,source:'UNKNOWN'}`, `telemetry_complete:false` | stub attempt |
| 3 | edge-failure | tool throws → tool.failed + execution.failed chain | error_code UPPER_SNAKE from registry; span closed | failing tool stub |
| 4 | unit | agent_id populated from `UKIT_AGENT_ID` env | envelope carries it; absent env → field absent (not empty string) | env set/unset |
| 5 | edge-disabled | stage off | zero records; runtime path unimpeded | off config |
| 6 | unit | emit failure never propagates | run completes; health counters show drop | throwing writer stub |
| 7 | edge-blocked | preflight-blocked run | `execution.blocked` with reason_code, no completed span | blocked-gate stub |

## Test Files

- `tests/core/agentRuntime/instrumentation.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/core/agentRuntime/instrumentation.test.js
npx vitest run tests/core/agentRuntime
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; agentRuntime + observability suites green.
- [ ] Every emitted span validateSemanticRecord-clean (test asserts through real validator).
- [ ] Trace linkage: ≥90% of spans in a run share the run's trace_id (asserted).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`agent_id` envelope field — spans stamp it), TASK-005 (`getRecorder`)

## Interfaces

- Consumes: `getRecorder` (TASK-005); recorder `startSpan/endSpan` (existing recorder API — verify shape in emit/recorder.js before use); registry names execution.*/tool.*/model.*/verification.completed (C54 baseline, already registered).
- Produces: live execution/tool/model/verification records; span-context convention `{trace_id,span_id,parent_span_id,execution_id,agent_id}` passed down run call chain — consumed by analytics fingerprints/summaries downstream.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Read `createRecorder` span API first — if `startSpan` returns a span handle, reuse it rather than hand-assembling records. Model resource values: only fill `PROVIDER` when the adapter actually observed provider usage; estimates stay ESTIMATED — inventing PROVIDER from a guess is a contract violation (DF-FR08).

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (ExecTask008, worktree .worktrees/task-008 @ branch handoff/task-008)
SUMMARY: Live DF2-FR07 instrumentation for agentRuntime. New `telemetry.js` owns the span-context convention (resolveTelemetry/newRunContext/makeSpanContext/emitSpanRecord/typedResource/reasonCodeForFailure + hrtime clock). supervisor.start() opens `execution.started` at entry (before preflight so refusals land `execution.blocked{reason_code}`), propagates the ctx via `start().telemetry`, opens a `tool.started` child before spawn (adapters-owned helpers), and `finalizeExit`/cancel-backstop/spawn-fail close `tool.*` + `execution.{completed|failed}` with measured duration_ms and registry error_code. adapters.js owns beginToolSpan/endToolSpan + adaptOutput toolSpan close. diagnostics.js hosts emitModelAttempt (model.started+completed/failed, DF-FR08 typed resource, telemetry_complete flag) + emitVerificationCompleted (outcome/duration/reason_code). agent_id: UKIT_AGENT_ID env → config.agent.id → absent (never '').
TEST_PLAN_FOLLOWED: task §Test Cases 1-7 all implemented (1→root+tool+model one-trace linkage; 2→UNKNOWN resource + telemetry_complete:false; 3→tool.failed+execution.failed registry code; 4→agent_id env set/unset; 5→stage-off zero accepted + unimpeded run; 6→throwing writer: run completes, dropped_write/write_failures counters; 7→launch_disabled → execution.blocked{GATE_BLOCKED}, no completed) + 2 extra (model.failed error_code path; registry-name coverage sweep). Every record asserted through real validateSemanticRecord post-gate + emit results asserted 'accepted'.
FILES_CHANGED:
  - src/core/agentRuntime/telemetry.js: NEW — span ctx plumbing, DF-FR08 typedResource, agent_id resolution, reason-code mapper, projectRoot inference from .ukit layout
  - src/core/agentRuntime/supervisor.js: telemetry lane resolve; execution root span at start() entry; blocked/failed/completed end records; tool child span around spawn; ctx propagation on start() result
  - src/core/agentRuntime/adapters.js: beginToolSpan/endToolSpan exports (tool.* emit owner); adaptOutput closes a passed toolSpan from summarized status
  - src/core/agentRuntime/diagnostics.js: emitModelAttempt + emitVerificationCompleted helpers (pure readers unchanged)
  - tests/core/agentRuntime/instrumentation.test.js: NEW — 9 tests
TESTS_ADDED:
  - tests/core/agentRuntime/instrumentation.test.js: run linkage+durations, host-blind UNKNOWN, model.failed code, tool/execution failure chain, agent_id env both ways, stage-off, writer-failure isolation, preflight blocked, registry-name sweep
RED_OUTPUT: |
  FAIL tests/core/agentRuntime/instrumentation.test.js (9 tests | 9 failed)
  TypeError: emitModelAttempt is not a function / execution.blocked absent —
  no telemetry surface existed; expected RED.
VERIFICATION:
  command: npx vitest run tests/core/agentRuntime/instrumentation.test.js
  result: 9 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/agentRuntime/instrumentation.test.js (9 tests) 237ms
  command: npx vitest run tests/core/agentRuntime
  result: 262 pass / 0 fail (26 files)
  output_excerpt: |
    Test Files  26 passed (26)   Tests  262 passed (262)
  command: npx vitest run tests/core/observability
  result: 495 pass / 2 fail — both rollout.test.js, identical on clean base (git stash verified: same 2 fails without my diff; worktree env gaps — nested vitest .bin missing + gitignored CLAUDE.md/AGENTS.md docs drift; same pre-existing failures TASK-004 recorded)
ISSUES: model.* helpers have no production caller inside agentRuntime — the runtime contains no model call seam (hosts own model transport; supervisor/adapters/VM cover subprocess/tool paths). Emit surface is tested end-to-end through the propagated span ctx and ready for host/vmEngine wiring; fabricating a model span with no model event would violate SPEC §7 no-fabrication.
HANDOFF_TO_REVIEWER: yes — independent reviewer reruns Verification Commands; INDEX marked pending_review.
NEXT: ready for review
NOTE: tool name uses spec.toolName??sideEffectClass??operationId (opaque code) — command/argv are DENIED_PAYLOAD_FIELDS. Unclassifiable failures map to HOST_BLIND rather than an invented reason; wall_timeout/stalled→TOOL_TIMEOUT, cancel→USER_CANCELLED, spawn EACCES/EPERM→PERMISSION_DENIED, ENOSPC→DISK_FULL.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same as reviewer — standing human-approved single-model override per PLAN.md + task Model-Tier Guard Override; flagged, proceeding)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/agentRuntime/instrumentation.test.js
  result: 9 pass / 0 fail
  command: npx vitest run tests/core/agentRuntime
  result: 262 pass / 0 fail (26 files)
  command: npx vitest run tests/core/observability
  result: 558 pass / 1 fail — rollout.test.js (dead-docs orphan, TASK-017 wave-9 artifact; diff touches zero observability files, pre-existing)
TEST_PLAN_COVERAGE: all-followed — 7/7 covered + 2 extra (model.failed code path, registry-name sweep); real asserts via live validateSemanticRecord; RED_OUTPUT present (module-missing failures)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/agentRuntime/supervisor.js:471-478 — closeOpSpans passes `errno: artErr` to reasonCodeForFailure, but artifacts.js:46 emits lowercase `'enospc'`; errno match is case-sensitive so an artifact-write ENOSPC lands as HOST_BLIND instead of DISK_FULL (fidelity only — still registry-honest)
    - file: src/core/agentRuntime/diagnostics.js:255-348 — emitModelAttempt/emitVerificationCompleted have no in-repo production caller (justified: agentRuntime has no model seam; ctx propagation via start().telemetry is the documented contract). Ensure host/vmEngine wiring task consumes them
    - file: src/core/agentRuntime/adapters.js:262-331 — adaptOutput `telemetry`/`toolSpan` params unused by any in-repo caller; convention reserved for hosts — harmless but adds unexercised surface
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Trace linkage, parent_span_id causality, DF-FR08 typed-resource honesty (UNKNOWN/ESTIMATED/PROVIDER), agent_id env behavior, stage-off zero-write, and writer-failure isolation all verified live. Span-close idempotency via op.spansClosed is correct; blocked runs emit execution.blocked with reason_code before op creation as designed.
