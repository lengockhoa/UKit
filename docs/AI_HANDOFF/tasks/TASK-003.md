# TASK-003 — Live-emit session-boot caller (BL-005)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-003, §6 (Backend, Performance), §14 (emit surface default)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`emit/lifecycle.js`'s emit layer gets a real production caller: a normal session writes
`execution.started` (and the matching terminal record the host can produce) into
`.ukit/storage/observability/segments/active.jsonl` **without** `ukit telemetry collect`,
lifting the observability-side join above the 1.4% baseline (TM §4). Delivery is a
mirrored emit module consumed by the SessionStart hook chain (Claude Code) and the
`session_start` bridge chain (omp) — `startLifecycle`'s interval timers cannot survive
short-lived hook child processes, so the emit is a bounded one-shot write per event
(SPEC §14 chosen default).

## Target Files
- `template_project/.claude/ukit/runtime/observability-emit.mjs` (new, + installed copy)
  + `src/core/observability/emit/sessionBoot.js` (new canonical twin) — standalone emit
  module: `emitSessionBoot({projectRoot, engine, sessionId})`,
  `emitOutcomeObserved({projectRoot, record})`; appends JSONL to
  `.ukit/storage/observability/segments/active.jsonl` (+ `_state.json` bookkeeping);
  never throws, never blocks exit, write bounded (<10ms); parity-locked pair.
- `src/core/observability/emit/lifecycle.js` — minimal: record builder/`semantic_name`
  constants shared with the twin so both emit paths produce identical record shape;
  `startLifecycle` itself unchanged.
- `template_project/.claude/settings.json` + `template_project/.omp/hooks/pre/ukit-bridge.js`
  (+ installed `.claude/`/`.omp/` mirrors) — SessionStart chain entry invoking the emit
  module (same `hook-chain-runner.mjs` command shape as `settings.json:158-174`) and the
  `session_start` bridge chain entry (`HOOK_EVENT_MAP` :64-66).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | session-start emit writes `execution.started` | record lands in `active.jsonl` with `semantic_name: execution.started`, `engine`, `sessionId`, `ts` | temp project root, invoke `emitSessionBoot` |
| 2 | edge (missing dirs) | `.ukit/storage/observability/` absent | directories created, record written, no throw | fresh temp dir |
| 3 | edge (error path) | write target unwritable / disk error | function returns without throwing; no partial line (write is atomic append or skipped) | chmod-0 fixture or injected fs failure |
| 4 | edge (boundary) | concurrent emits from two sessions | both records present, valid JSONL each, `_state.json` consistent | parallel Promise.all emit |
| 5 | regression | observability-side join metric | RED before: fresh session emits 0 records for the boot. GREEN: `execution.started` present for the new boot | seeded session + TM §2 counter |

## Test Files

- `tests/core/observability/sessionBoot.test.js` (new) — cases 1-4 on the canonical twin.
- `tests/hooks/observabilityEmit.test.js` (new) — mirror invocation + chain-wiring case 5.
- `tests/consistency/` parity test covering `sessionBoot.js` ↔ `observability-emit.mjs`
  (name per existing convention, e.g. inside or beside `projectImportantRuntimeParity.test.js`).

## Verification Commands

```bash
yarn test tests/core/observability/sessionBoot.test.js tests/hooks/observabilityEmit.test.js tests/audit/lifecycle.test.js tests/core/observability/lifecycle.test.js tests/core/memoryLifecycle.test.js
node scripts/install/sync-installed-mirror.mjs --check
yarn test tests/consistency/projectImportantRuntimeParity.test.js tests/manifest/settingsHookCoverage.test.js tests/hooks/ompHookBridge.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED output pasted).
- [ ] SessionStart (CC) and `session_start` (omp) each produce an `execution.started`
      record on a real event; records are fire-and-forget and cannot delay the session.
- [ ] Parity test covers canonical↔mirror record shape.
- [ ] `sync-installed-mirror --check` clean; `settingsHookCoverage`/`ompHookBridge`
      tests pass (chain changes are covered).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: record shape/`semantic_name` values from
  `src/core/observability/emit/lifecycle.js` (`execution.started` et al. per TM §2).
- Produces: `emitSessionBoot({projectRoot, engine, sessionId})` and
  `emitOutcomeObserved({projectRoot, record: OutcomeRecord})` — imported by TASK-005's
  terminal emitters (`record-execution.mjs`, `stop-coordinator.mjs`) and available to
  `ukit-bridge.js` chains. Segment layout identical to `lifecycle.js` writer
  (`active.jsonl` + `_state.json`).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
`startLifecycle` has zero production callers today (GTA). Hook children are
short-lived — interval timers can't outlive them — so the deliverable is the mirrored
one-shot emitter called by the real session event chains; the `src/` twin lets
`feedback.js`-style CLI callers share the record builder. If the executor finds a
cheaper wired path (e.g. `feedback.js` already writes compatible records and only
needs a session-start call site), document the substitution in the report — the
acceptance is the record landing in `active.jsonl`, not the call path's name.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
