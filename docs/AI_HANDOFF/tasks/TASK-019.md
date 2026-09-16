# TASK-019 — Add direct-hook latency telemetry

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H08

## Goal
Give direct Claude hooks the same bounded observability as OMP so gateway silence, hook latency, overflow, and timeout can be correlated.

## Target Files
- `.claude/ukit/runtime/hook-telemetry.mjs`, template mirror — redacted append API.
- `.claude/hooks/*.sh`, template mirrors — envelope/finish markers through shared runner.
- `tests/hooks/hookTelemetry.test.js` — schema, bounds, redaction, rotation tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | direct hook invocation | RED: no row today; GREEN: one versioned timing row |
| happy | normal direct hook | one JSONL row with event/tool/hook/elapsed/outcome |
| edge | payload contains synthetic secret | value absent; only safe metadata stored |
| edge | telemetry dir unwritable | hook behavior/status unchanged |
| boundary | file exceeds cap | bounded rotation/pruning, no hot-path sweep |

## Test Files
- `tests/hooks/hookTelemetry.test.js`
- `tests/hooks/sensitiveDataGuard.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/hookTelemetry.test.js tests/hooks/sensitiveDataGuard.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Direct and OMP rows share a versioned schema.
- [ ] Telemetry is advisory and bounded.
- [ ] No stdin/stdout body or detected secret is persisted.

## Dependencies
- TASK-014, TASK-016, TASK-018

## Interfaces
- Consumes: `recordHookTiming({sessionId,event,tool,hook,elapsedMs,outcome})`.
- Produces: `.ukit/storage/cache/hook-latency/<session>.jsonl` metadata only.

## Discussion
Session IDs must pass existing `safeName`; telemetry failures never weaken fail-closed gates.
