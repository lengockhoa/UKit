# TASK-008 — O1: no-staging telemetry arm path (engine half)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#19-#20), §7 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, §6 Performance, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Give `hook-telemetry` a way to time a hook that never stages stdin: `--finish` accepts an
explicit start timestamp plus session/event overrides through the environment, and the
shell arm helper can create a start marker without adding a node spawn to the hot path.
This is the engine half of O1 — the four hooks are wired in TASK-009.

## Target Files

- `templates/.claude/ukit/runtime/hook-telemetry.mjs` — accept `UKIT_TEL_START_MS` and `UKIT_TEL_SESSION_ID`/`UKIT_TEL_EVENT` in `finishMain()`
- `templates/.claude/ukit/runtime/hook-telemetry.sh` — add the no-staging arm helper
- `.claude/ukit/runtime/hook-telemetry.mjs` — byte-identical mirror
- `.claude/ukit/runtime/hook-telemetry.sh` — byte-identical mirror

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `--finish` with `UKIT_TEL_START_MS` writes a row with a measured `elapsedMs` | row exists, `elapsedMs` finite and >= 0 | env-only invocation, no staged payload |
| 2 | edge | no staged input and no start marker keeps `elapsedMs` null | `elapsedMs === null`, row still written | `--finish` with no relevant env |
| 3 | edge | staged-file mtime still wins when `UKIT_TEL_START_MS` is absent | `elapsedMs` derived from the mtime envelope as today | staged `UKIT_INPUT_FILE` only |
| 4 | happy | `UKIT_TEL_SESSION_ID`/`UKIT_TEL_EVENT` override the payload-derived envelope fields | row carries the supplied session id and event | env override + no payload |
| 5 | edge | an unwritable telemetry dir still returns cleanly and never fails the hook | no throw, exit 0 | telemetry dir replaced by a regular file |

## Test Files

- `tests/hooks/hookTelemetry.test.js` — existing suite for the writer, `--finish` CLI, rotation, and safety posture.

## Verification Commands

```bash
yarn test tests/hooks/hookTelemetry.test.js
yarn test tests/consistency/templateParity.test.js
```

## Acceptance Criteria

- [ ] All 5 test cases pass with fresh output in the Executor Report.
- [ ] Without any new env, `--finish` behaviour is byte-for-byte what it is today (no regression for the 18 wired hooks).
- [ ] `elapsedMs` is never coerced to 0 when unknown; the unknown-vs-zero distinction is preserved.
- [ ] The arm helper spawns no node process; a start marker file's mtime is the start reference.
- [ ] Template and installed copies of both files remain byte-identical.
- [ ] `buildTimingRow`'s allowlist contract is unchanged for the fields TASK-010 adds.

## Dependencies

- (none)

## Interfaces

- Consumes: `appendTelemetryRow(projectRoot, sessionId, row, options)` and `buildTimingRow(entry)` from `templates/.claude/ukit/runtime/hook-telemetry.mjs`; the existing `ukit_hook_telemetry_finish` EXIT-trap contract in `hook-telemetry.sh`.
- Produces: `--finish` reads `UKIT_TEL_START_MS` (epoch ms), `UKIT_TEL_SESSION_ID`, `UKIT_TEL_EVENT`, `UKIT_TEL_HOOK`, `UKIT_TEL_RC`; a no-staging arm helper in `hook-telemetry.sh` that TASK-009 sources from the four hooks. TASK-010 extends the row allowlist with `stageMs`.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 4 target files (2 template + 2 mirror), 5 test
cases, 2 verification commands — within thresholds. No violation.

Why 4 targets rather than 2: `tests/consistency/templateParity.test.js` asserts the runtime
directory is byte-identical across the mirror, so the `.claude/` copies are not optional
follow-ups. The target count is the only criterion near its limit; splitting the mirrors
into a separate task would create a wave whose only job is `cp`, which the plan's
same-file rule does not permit.

Perf constraint (SPEC §6): the arm must not add a node spawn. Prefer a `mktemp` marker file
whose mtime is the start reference — `date +%s%N` is not portable on macOS.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
