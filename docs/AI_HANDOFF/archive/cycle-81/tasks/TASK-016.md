# TASK-016 — Doctor: flight-recorder health section

- Status: `ready`
- Size: `S`
- Wave: `8`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR16, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`ukit doctor` gains a flight-recorder block: observability stage + per-seam
stages, segment count/bytes, queue + drop counters, last-projection lag,
crash count — every value `unknown` when unavailable; FAIL-class only on
hard faults (segment root unwritable at stage≠off), WARN on lag/degraded.

## Target Files

- `src/cli/commands/doctor.js` — add `[UKit] Flight recorder:` section after existing user-layer block; reads recorderHealth-equivalent disk state (segments + last-projection.json + crashes/) — must work WITHOUT a live recorder (cold process).

## Progress

- 2026-09-26T15:51:30 · milestone: green — cold disk inspection + section + --json key · last-green: doctorCommand.test.js 52/52, hookChainDoctor.test.js 13/13, tests/cli 278/278 · files: src/cli/commands/doctor.js, tests/cli/doctorCommand.test.js, docs/AI_HANDOFF/tasks/TASK-016.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | doctor on seeded observability root → counters + lag printed | lines contain stage/sectors/counts | tmp projectRoot |
| 2 | edge-empty | no observability dir | all fields `unknown`; no crash; exit unchanged | empty root |
| 3 | edge-degraded | unwritable segment root + stage canary | WARN/FAIL line with typed reason | chmod-0 root |
| 4 | unit | crash files present → `crashes: N` | count matches dir | seeded crashes/ |
| 5 | unit | `--json` output includes flight-recorder object | parseable; keys present | same fixture |

## Test Files

- `tests/cli/doctorCommand.test.js` — extend existing file.

## Verification Commands

```bash
npx vitest run tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js
npx vitest run tests/cli
```

## Acceptance Criteria

- [ ] All Test Cases PASS; cli suite green.
- [ ] Doctor read-only: never writes/rotates/queues — verify no fs writes in the section.
- [ ] `unknown` convention preserved; never 0-for-unknown.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-005 (health/segment-root convention), TASK-012 (`last-projection.json` format — functional dep for lag field; field shows `unknown` until that lands)

## Interfaces

- Consumes: segment root convention `.ukit/storage/observability/segments` (TASK-005), `last-projection.json` (TASK-012), crashes/ dir (TASK-004), `resolveSeamStages` (rollout.js).
- Produces: doctor section lines + JSON keys — user-facing diagnostics contract.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Doctor must NOT import lifecycle/getRecorder (that spawns a live recorder + queue). Read disk state directly — if TASK-012 hasn't landed, read the stamp file defensively (`unknown` when absent); do not hard-depend on the other task's completion.

---

## Model-Tier Guard Override


OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (ExecTask016)
SUMMARY: `ukit doctor` gains a `[UKit] Flight recorder:` section after the user-layer block, read COLD from disk (no getRecorder/recorderHealth — lifecycle.js imported for `observabilityRoot`/`segmentsRoot` path helpers only). Prints resolved per-seam stages (`resolveSeamStages` over the merged runtime config), segment count/bytes (`listSegments`+`totalSegmentBytes`), queue depth/dropped (`unknown` — live-only counters), last-projection lag (`last-projection.json` stamp vs `MIN_PROJECTION_INTERVAL_MS`), and crash count (`readCrashReports` coverage.files). FAIL-class only on `segments_root_unwritable` (W_OK probe walking to nearest existing ancestor, gated on recorder seam ≠ off) → owner-action check → exit 1. WARN on `segments_unreadable`, `segments_degraded` (skipped files), `projection_stale`. `--json` emits `{permissions, flight_recorder}` — null = unknown, mirroring `ukit telemetry status`.
TEST_PLAN_FOLLOWED: task §Test Cases (all 5 covered; +2 extra: off-seam skip of writability probe, stale-stamp WARN)
FILES_CHANGED:
  - src/cli/commands/doctor.js: observability imports; `inspectFlightRecorderDisk`/`printFlightRecorderSection`/`flightRecorderJson` helpers; section printed after user-layer block; fail faults pushed to projectChecks (blocking owner-action); `--json` payload extended with `flight_recorder`
  - tests/cli/doctorCommand.test.js: `seedObservability` fixture + `doctor flight recorder` describe — 6 tests
TESTS_ADDED:
  - tests/cli/doctorCommand.test.js: seeded-root counters+lag, absent-dir all-unknown, unwritable-root FAIL+exit 1, stage-off skip probe, stale-projection WARN (no exit), --json flight_recorder shape
RED_OUTPUT: `npx vitest run tests/cli/doctorCommand.test.js` → 6 failed / 46 passed — `toContain('Flight recorder:')` / `flight_recorder` undefined (feature absent — expected RED)
VERIFICATION:
  command: npx vitest run tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js
  result: 65 pass / 0 fail (2 files)
  output_excerpt: |
    ✓ tests/cli/doctorCommand.test.js (52 tests) 989ms
    Test Files  2 passed (2)
    Tests  65 passed (65)
  command: npx vitest run tests/cli
  result: 278 pass / 0 fail (19 files)
  output_excerpt: |
    ✓ tests/cli/updateCommand.test.js (9 tests)
    ✓ tests/cli/metricsCommand.test.js (7 tests)
    ✓ tests/cli/feedbackCommand.test.js (6 tests)
    Test Files  19 passed (19)
    Tests  278 passed (278)
ISSUES: none. Read-only verified by construction — the section uses fs.access/readdir/stat/readFile only; `resolveSeamStages` and `readCrashReports` are pure reads.
HANDOFF_TO_REVIEWER: yes — spec-section task; reviewer picks up `pending_review` per file-based handoff.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js
  result: 65 pass / 0 fail (2 files); npx vitest run tests/cli → 280 pass / 0 fail (19 files)
TEST_PLAN_COVERAGE: all-followed — 5/5 rows implemented with real assertions (seeded counters+lag, absent-dir all-unknown incl. no exit change, unwritable FAIL+exit 1, crashes count, --json shape) +2 extras (stage-off probe skip, stale-stamp WARN); RED_OUTPUT contains real failing output (6 failed / 46 passed)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/cli/commands/doctor.js:152 — early return when `observabilityRoot` is absent skips the writability probe entirely; a stage≠off project that never recorded (root never seeded) loses the `segments_root_unwritable` FAIL that would fire on first emit. Probe `probeWritableSegmentsRoot` before/independent of the obsRoot existence gate — its ancestor-walk already handles absent roots. Behavior-correct on every tree where .ukit is seeded; completeness gap only.
NOTES: Single-model host — same-model executor/reviewer accepted per file's human-approved override (Model-Tier Guard Override). Read-only contract verified: section uses fs.access/readdir/stat/readFile only; no getRecorder/recorderHealth import; exitCode wiring confirmed at doctor.js:774-790; --json lane also exits 1 on FAIL (line 302). Stamp field `projected_at` matches schedule.js:86.
NEXT_STATUS_FOR_INDEX: approved
