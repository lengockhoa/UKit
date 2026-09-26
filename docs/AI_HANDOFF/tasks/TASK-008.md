# TASK-008 — agentRuntime instrumentation: execution/tool/model/verification spans

- Status: `ready`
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
