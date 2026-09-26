# TASK-005 — Recorder lifecycle: memoized recorder, interval/exit flush, health

- Status: `pending_review`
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
- 2026-09-26T11:40:00+07:00 · milestone: green — lifecycle suite 10/10, recorder suite green · last-green: lifecycle.test.js 10/10 + recorder.test.js 14/14 · files: src/core/observability/emit/lifecycle.js, src/core/observability/emit/recorder.js, tests/core/observability/lifecycle.test.js, docs/AI_HANDOFF/tasks/TASK-005.md · drift: recorder.js touched — health() needed boot_id/writer_id ids for crash-capture wiring + flushes/last_flush counters for recorderHealth(); also fixed latent writeBounded bug where unbounded flush() short-circuited to 'deadline' (interval flush depends on it)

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

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: ExecTask005 (omp:task)
SUMMARY: `emit/lifecycle.js` — memoized `getRecorder` per project root (disabled recorder when root missing, `recorder-disabled` drops), `startLifecycle` wiring unref'd 30s interval flush (unbounded drain), `beforeExit` flush bounded by 2s deadline (re-entry guarded — beforeExit re-fires while an async handler keeps the loop alive), stage-gated crash capture under `.ukit/storage/observability/` (off = zero disk writes), `recorderHealth()` merging recorder counters with `emitted`/`dropped`/`flushed` aliases + `in_flight` handle, `resetForTests()`. `recorder.js`: health() now exposes `boot_id`/`writer_id` (crash-capture ids) + `flushes`/`last_flush`; fixed latent `writeBounded` bug where a non-finite budget (bare `flush()`, the interval path) returned 'deadline' without ever awaiting the write.
TEST_PLAN_FOLLOWED: task §"Test Cases" — all 7 covered (1→memoization, 2→interval flush via fake timers into active.jsonl, 3→slow writer + 50ms exit deadline → partial/deadline, 4→registerCrashCapture spy + dispose on stop, 5→stage off: dropped/stage-off + zero disk writes, 6→queue_depth/emitted/dropped/flushed/write_failures counters, 7→null config inert) + 3 extra (missing-root disabled recorder, handle-leak listener counts, resetForTests).
FILES_CHANGED:
  - src/core/observability/emit/lifecycle.js: NEW — getRecorder/startLifecycle/recorderHealth/resetForTests/observabilityRoot/segmentsRoot
  - src/core/observability/emit/recorder.js: health() exposes ids + flushes/last_flush; writeBounded unbounded-budget fix
  - tests/core/observability/lifecycle.test.js: NEW — 10 tests

RED_OUTPUT:
  FAIL  tests/core/observability/lifecycle.test.js
  Error: Failed to load url ../../../src/core/observability/emit/lifecycle.js ... Does the file exist?
   Test Files  1 failed (1)
        Tests  no tests

VERIFICATION:
  command: npx vitest run tests/core/observability/lifecycle.test.js tests/core/observability/recorder.test.js
  result: 24 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/lifecycle.test.js (10 tests) 75ms
    ✓ tests/core/observability/recorder.test.js (14 tests) 225ms
    Test Files  2 passed (2)
         Tests  24 passed (24)

  command: npx vitest run tests/core/observability
  result: 486 pass / 2 fail — both in rollout.test.js, PRE-EXISTING (verified identical on clean tree via stash: `yarn vitest` spawn + `yarn docs:render:check` env failures; unrelated to this task — spawn env, not code)
  output_excerpt: |
    × rollout — security gates independent > recorder+projector force-enabled … → error Command "vitest" not found.
    × rollout — version + artifact + docs parity > npm pack … docs:render:check green → Command failed with exit code 1.
    Test Files  1 failed | 23 passed (24)
         Tests  2 failed | 486 passed (488)
    [baseline clean-tree run: 2 failed | 6 passed (8) — identical failures]

ISSUES:
  - writeBounded had a latent defect: bare `flush()` (no deadline → remaining=Infinity) short-circuited to 'deadline' and never wrote. All prior callers passed deadlineMs so it was unexercised; the interval flush depends on the unbounded path. Fixed: non-finite budget awaits writePromise directly; non-positive still returns 'deadline'. recorder.test.js 14/14 still green.
  - Crash capture is stage-gated at startLifecycle: stage 'off' → no crashes/ dir (test 5's "zero disk writes"). A runtime stage promotion mid-process does not retro-install capture — documented in module header.
  - `.ukit/storage/` already covered by `/.ukit/` via ensureGitignore.js WANTED list — no new ignore machinery added, per planner note.
  - 2 rollout.test.js failures are environmental (yarn spawn / docs render), identical on the clean base tree — flagged for the orchestrator, out of scope here.
HANDOFF_TO_REVIEWER: yes — all task verification commands pass for touched surface
NEXT: ready for review (STATUS: DONE)

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same as reviewer — standing human-approved single-model override per PLAN.md; flagged, proceeding)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/lifecycle.test.js tests/core/observability/recorder.test.js
  result: 24 pass / 0 fail
  command: npx vitest run tests/core/observability
  result: 558 pass / 1 fail — rollout.test.js dead-docs orphan docs/OBSERVABILITY.md; pre-existing, introduced by TASK-017 wave-9 commit, unrelated to this diff
TEST_PLAN_COVERAGE: all-followed — 7/7 covered + 3 extra (disabled recorder, handle-leak listener counts, resetForTests); real asserts throughout; RED_OUTPUT present (module-not-found load failure)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/observability/emit/lifecycle.js:141 — `const DISABLED_KEY = Symbol('disabled')` is dead code, never referenced
    - file: src/core/observability/emit/lifecycle.js:123 — disabled recorder `startSpan()` returns `{ ended: true }` with no `trace_id`/`span_id`/`execution_id`/`operation`; shape differs from live recorder's span (recorder.js:244-252). Harmless today (no caller uses ids on a disabled recorder; endSpan guard rejects it), but an easy latent contract drift — return a full-shaped ended span
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Correctness verified against actual signatures — pump() serialization makes lifecycle.inFlight overwrite safe; writeBounded Infinity fix is real (interval flush depended on it). The 1 rollout failure is TASK-017's doc-orphan, not this diff; orchestrator should route it to TASK-017's review.
