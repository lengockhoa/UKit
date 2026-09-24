# TASK-007 — Bounded recorder: emit, spans, stage config, flush

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR04, DF-FR08; §6; §8; §13
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Implement the single semantic emission seam — `createRecorder` with bounded queue, non-blocking emit, span helpers, deadline-aware flush, and the `observability.stage` config gate (`off|shadow|canary|default`, default `off`) — plus wire the `--recorder` bench subcommand.

## Target Files

- `src/core/observability/emit/` (new dir) — `recorder.js` (`createRecorder({ root, config })` per SPEC §8: emit/startSpan/endSpan/flush/health, bounded queue), `config.js` (`resolveStage(config)` from `observability.stage`, default `off`, kill-switch read) — ONE module target
- `scripts/bench/data-foundation.mjs` — implement `--recorder` subcommand (replaces TASK-002's exit-2 stub; measures accepted/dropped/latency distribution on corpus)
- `tests/core/observability/recorder.test.js` (new)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | stage off = zero writes, zero throw | `stage: 'off'` (default when config absent): `emit()` returns `{ status: 'dropped', reason: 'stage-off' }`; no files created; never throws | temp root |
| 2 | unit | happy emit→flush→read | corpus records flow: sanitize → queue → batched write → `readSegments` returns identical accepted set in (writer_id, sequence) order | temp root + corpus |
| 3 | edge | queue overflow + writer failure | queue at bound → oldest-dropped counter increments, `emit` returns dropped reason, CALLER never blocks; writer inject-failure → typed FlushResult error, task continues | temp root, tiny queue |
| 4 | edge | slow filesystem deadline | injected 10s-latency write + `flush({ deadlineMs: 50 })` → flush returns `partial` before deadline; no sync-fs call anywhere (assert via instrumented fs mock) | mocked fs |
| 5 | edge | no fabricated model data | emitting a `model.completed` record without host-reported usage → record passes with `resource.source: 'UNKNOWN'`; recorder never invents token counts or cache hits | synthetic |
| 6 | regression | bench stub upgrade | `--recorder` now exits 0 with accepted/dropped/p95-latency summary on corpus; `--analytics` still exits 2 (owned by TASK-008) | CLI |

## Test Files

- `tests/core/observability/recorder.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/recorder.test.js tests/core/observability/segments.test.js tests/core/observability/privacy.test.js
node scripts/bench/data-foundation.mjs --recorder
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `createRecorder` exists with SPEC §8 signature: emit/startSpan/endSpan/flush/health.
- [ ] Stage gate default-off; kill switch (config set off) verified; no LLM, no sync fs, no daemon.
- [ ] Existing suites (segments, privacy) still green — recorder composes, does not fork them.
- [ ] Overhead measured on corpus with distribution output (not a hypothetical µs target).
- [ ] Tests PASS after RED.

## Dependencies

- TASK-003 (validate), TASK-004 (sanitize gate), TASK-006 (segments writer/retention/recovery APIs)

## Interfaces

- Consumes: `validateSemanticRecord` (TASK-003); `sanitizeObserved` (TASK-004); `retention.enforceRetention`, `recovery.recoverTail` (TASK-006)
- Produces: `createRecorder({ root, config })` (TASK-008 fixtures setup, TASK-009 support trigger path, TASK-014 rollout flags); `resolveStage(config): 'off'|'shadow'|'canary'|'default'` from `emit/config.js` (TASK-014).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: TASK-006 owns `segments/*.js` — import its exports, do not reimplement writes. The installed-hook mirror integration is explicitly OUT of this cycle (SPEC §3): recorder is captured CLI-side/source-library only. Do not touch `template_project/.claude/ukit/runtime/*`.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
