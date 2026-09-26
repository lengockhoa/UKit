# TASK-012 — Support projection scheduling (interval + post-collect refresh)

- Status: `ready`
- Size: `M`
- Wave: `7`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR12, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Automatic support-folder refresh behind the projector seam (canary+):
after `ukit telemetry collect` completes AND on lifecycle interval ≥15min
(`observability.projector.min_interval_ms` overridable), run
`projectSupport` — bounded, degrade-typed, freshness lag stamped. Manual
`export-support` stays immediate (TASK-009).

## Target Files

- `src/cli/commands/telemetry.js` — post-collect hook: after ingest+flush, call `maybeRefreshSupport({projectRoot,config,now})` (collect path only).
- `src/core/observability/emit/lifecycle.js` — extend `startLifecycle` with an unref'd ≥15min projection-refresh timer calling `maybeRefreshSupport` (same file as TASK-005 — serialized by dependency, waves 3→7).
- `src/core/observability/support/schedule.js` — NEW: `maybeRefreshSupport({projectRoot,config,recorder?,now?}) → {status:'refreshed'|'skipped',reason}`; interval gate persisted in `.ukit/storage/observability/last-projection.json`; wraps `projectSupport` (readSegments root mode).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | first refresh → projectSupport runs, last-projection stamp written | `{status:'refreshed'}`; support dir populated | tmp home+segments |
| 2 | edge-interval | second refresh 1min later | `{status:'skipped',reason:'min_interval'}` | prior stamp |
| 3 | unit | refresh ≥15min later (injected now) | refreshed again | moved clock |
| 4 | edge-stage | projector seam below canary | skipped/stage_off; no write | stage shadow config |
| 5 | edge-degraded | Documents unresolvable | `{status:'skipped',reason:documents_*}`; collect still exit 0 | bad homeDir |
| 6 | unit | collect triggers refresh end-to-end | support dir appears after `ukit telemetry collect` | integrated tmp env |
| 7 | unit | lifecycle timer (injected 15min interval) triggers refresh in-process | `maybeRefreshSupport` invoked by the unref'd timer; `stop()` clears it | fake-timer lifecycle + schedule seam |

## Test Files

- `tests/core/observability/schedule.test.js` — NEW.
- `tests/cli/telemetryCommand.test.js` — extend with row 6 (same file as TASK-009 — wave-separated, sequential writes OK).

## Verification Commands

```bash
npx vitest run tests/core/observability/schedule.test.js tests/cli/telemetryCommand.test.js tests/core/observability/support.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] Interval gate is honest: stamp file corrupt → treated as absent → refresh once (never crash-loop).
- [ ] Refresh never blocks collect beyond its deadline.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-005 (`startLifecycle` extended in-place — same file), TASK-009 (telemetry.js exists), TASK-011 (projector carries anomaly/crash surfacing — functional, not file, dependency)

## Interfaces

- Consumes: `projectSupport(snapshot,options)` (existing), `resolveSeamStages/resolveSeamConfig` (rollout.js), `readSegments` root-mode snapshot, lifecycle `getRecorder` for in-process collect path.
- Produces: `maybeRefreshSupport(...)` + `last-projection.json` stamp + lifecycle refresh timer — consumed by doctor lag metric (TASK-016).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Scheduling lives at CLI/lifecycle level (per-invocation + collect-driven), NOT a daemon — spec forbids daemons. 15min floor is a minimum gap between writes; a long-running `ukit` process refreshes via lifecycle timer (unref'd) using the same `maybeRefreshSupport`.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
