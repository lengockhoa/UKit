# TASK-005 — Recorder lifecycle: memoized recorder, interval/exit flush, health

- Status: `ready`
- Size: `M`
- Wave: `3`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR05, §6 Observability, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`emit/lifecycle.js` owns the live recorder for a `ukit` process:
`getRecorder({projectRoot,config})` memoized per (segment root, boot_id);
`startLifecycle()` wires a 30s interval flush (unref'd), exit-signal flush
with deadline, and crash-capture registration; `recorderHealth()` exposes
queue/write/drop/flush counters for status/doctor.

## Target Files

- `src/core/observability/emit/lifecycle.js` — NEW: `getRecorder`, `startLifecycle({flushIntervalMs?,exitDeadlineMs?}) → {stop()}`, `recorderHealth() → counters`, `resetForTests()`. Segment root = `<projectRoot>/.ukit/storage/observability/segments`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `getRecorder` twice with same root → same instance; different root → different | memoization by key | two tmp roots |
| 2 | unit | interval flush drains queue within fake-timer tick | records land in active.jsonl | injectable clock/timer |
| 3 | edge-deadline | slow writer + 50ms exit deadline | flush returns partial; process path not blocked | slow-writer stub |
| 4 | unit | crash capture registered by startLifecycle | `crashes/` handlers installed; dispose on stop | spy on registerCrashCapture |
| 5 | edge-disabled | `observability.stage:'off'` | recorder emits dropped/stage_off; zero disk writes; health counts | off config |
| 6 | unit | `recorderHealth()` returns queue_depth, emitted, dropped, flushed, write_failures | counters reflect forced drops + flush | forced scenario |
| 7 | edge-no-config | absent config | stage off → inert recorder, no throw | null config |

## Test Files

- `tests/core/observability/lifecycle.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/core/observability/lifecycle.test.js tests/core/observability/recorder.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] No unref'd handles leak: `stop()` clears timer+handlers; process can exit.
- [ ] Recorder root lives under `.ukit/storage/observability/` (bounded, gitignored — verify .gitignore covers it or add pattern via existing mechanism, NOT .claude mirror).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-004 (`registerCrashCapture` signature consumed)

## Interfaces

- Consumes: `createRecorder({root,config,queueSize?,writer?,clock?})` (emit/recorder.js), `registerCrashCapture({root,writerId,bootId})` (TASK-004), `resolveStage` (emit/config.js).
- Produces: `getRecorder({projectRoot,config})`, `startLifecycle()`, `recorderHealth()` — consumed by TASK-006/007/008 emit call sites, TASK-009 CLI, TASK-012 scheduling, TASK-016 doctor.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Segment root convention follows existing `.ukit/storage/` layout (bounded dirs like `cache/hook-latency/`). Executor: check whether `.gitignore`/`gitignoreSync` already covers `.ukit/storage/` — if a manifest lists ignored paths, reuse it; do NOT add new ignore machinery.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
