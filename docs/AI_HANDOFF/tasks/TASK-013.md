# TASK-013 — Outcome signals: `outcome.observed` from feedback + verification

- Status: `ready`
- Size: `S`
- Wave: `7`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR13, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`evaluation/outcomes.js` exposes `recordOutcome({recorder,ref,verdict,kind,
source})` → emits `outcome.observed` records. Wire `ukit feedback` (manual
wrong-route labels) and feedback-event ingestion so user acceptance signals
land as canonical records joinable to traces by `trace_ref`/`execution_ref`.

## Target Files

- `src/core/observability/evaluation/outcomes.js` — NEW: `recordOutcome(...) → EmitResult`; verdict enum `accepted|rejected|revised|unknown`; kind enum `user-correction|acceptance|verification|manual`; invalid → `{status:'dropped',reason:'invalid-verdict'}`.
- `src/cli/commands/feedback.js` — after `appendManualLine`, emit `outcome.observed` via `getRecorder` (best-effort, never blocks the command; stage off → silent skip).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | recordOutcome accepted user-correction → outcome.observed record | validates; payload verdict/kind/ref correct | recorder spy |
| 2 | edge-invalid | verdict `'maybe'` | `{status:'dropped',reason:'invalid-verdict'}` | — |
| 3 | edge-empty | missing ref (no trace/execution) | record emitted with `ref:{kind:'unresolved'}` + honest coverage flag — never fabricated | no-ref call |
| 4 | unit | `ukit feedback "wrong route"` → manual line + outcome record | both written; CLI exit 0 | tmp projectRoot, seeded recorder |
| 5 | edge-disabled | stage off during feedback | manual line still written; no outcome record; no error | off config |

## Test Files

- `tests/core/observability/outcomes.test.js` — NEW.
- `tests/cli/` — extend the existing feedback command test file (executor: locate via tests-map `src/cli/commands/feedback.js`; if none exists add cases into outcomes.test.js via runFeedback import).

## Verification Commands

```bash
npx vitest run tests/core/observability/outcomes.test.js
npx vitest run tests/cli tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suites green.
- [ ] `ukit feedback` UX unchanged (same output lines, same file).
- [ ] Ref resolution is honest — unknown links marked, never guessed.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`outcome.observed` name), TASK-005 (`getRecorder`)

## Interfaces

- Consumes: `getRecorder` (TASK-005), `SEMANTIC_REGISTRY['outcome.observed']` (TASK-001), `appendManualLine` internals (existing).
- Produces: `recordOutcome(...)` + live `outcome.observed` records — consumed by evaluator runner + scorecard pairing (TASK-014), analytics downstream.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
feedback.js is a thin CLI; the emit must not change its latency contract — build the record inline (≤10 fields) and emit; on any failure continue silently (outcome telemetry must never break the feedback UX).

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
