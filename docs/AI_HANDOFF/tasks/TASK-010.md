# TASK-010 — O3: split stdin-stage time from execution time in telemetry rows

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#23-#24), §7 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009, §7, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make hook wall-time interpretable by recording how much of it was the hook waiting on
stdin versus actually executing — a chain-level `stdinStageMs` measured around the runner's
bounded stdin read, and an optional direct-hook `stageMs` — so the known tail artifact
(producers holding the pipe open) stops looking like a slow hook.

## Target Files

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — measure `readStdinBounded()` and put `stdinStageMs` on the chain row
- `templates/.claude/ukit/runtime/hook-telemetry.mjs` — add optional `stageMs` to the row allowlist
- `.claude/ukit/runtime/hook-chain-runner.mjs` — byte-identical mirror
- `.claude/ukit/runtime/hook-telemetry.mjs` — byte-identical mirror
- `scripts/perf/audit-perf.mjs` — report the exec-vs-stage split, null-safe
- `tests/hooks/hookStageTiming.test.js` — new suite

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | a chain row carries a finite `stdinStageMs` | `stdinStageMs` present, finite, >= 0, <= elapsedMs | runner invoked with a stdin payload |
| 2 | happy | a direct-hook row carries `stageMs` when both markers exist | `stageMs` finite and present | staged payload + start marker |
| 3 | edge | rows with neither marker stay null-safe end to end | fields null or absent; audit renders no `NaN` or `undefined` string | row written with no stage data |
| 4 | edge | `stdinStageMs` never exceeds the row's `elapsedMs` | `stdinStageMs <= elapsedMs` | slow-stdin fixture |
| 5 | regression | rows without the new fields still parse and aggregate as before | existing counts and per-hook stats unchanged | fixture dataset predating the new fields |

## Test Files

- `tests/hooks/hookStageTiming.test.js` — new file (cases 1-4).
- `tests/handoff/cycle42/perfFindings.test.js` — extend with the null-safe split rendering (case 3), run via `node --test` (`tests/handoff/**` is excluded from vitest), or add the assertion to the new file if the audit invocation is already covered there.

## Verification Commands

```bash
yarn test tests/hooks/hookStageTiming.test.js
node --test tests/handoff/cycle42/perfFindings.test.js
yarn test tests/consistency/templateParity.test.js
node scripts/perf/audit-perf.mjs --bench-iterations 2
```

## Acceptance Criteria

- [ ] All 5 test cases pass with fresh output in the Executor Report.
- [ ] `TELEMETRY_VERSION` is NOT bumped; the new fields are additive and optional, so every existing reader keeps working (SPEC §3).
- [ ] Old rows lacking the fields aggregate exactly as before — proven by a fixture dataset.
- [ ] `audit-perf.mjs` renders the split only when the data exists and writes nothing that renders as `NaN`.
- [ ] Template and installed copies of both runtime files remain byte-identical.
- [ ] No regression in `tests/hooks/hookChainConsolidation.test.js`, `tests/hooks/hookChainModuleSteps.test.js`, or `tests/hooks/hookTelemetry.test.js`.

## Dependencies

- TASK-001 (touches the same runner loop and `--emit-verdict` path)
- TASK-004 (may edit the same runner file; runs first so the two never overlap in one wave)
- TASK-006 (`audit-perf.mjs` provenance fields the split reporting extends)
- TASK-008 (the telemetry row allowlist `stageMs` joins)

## Interfaces

- Consumes: `readStdinBounded()` in `templates/.claude/ukit/runtime/hook-chain-runner.mjs`; `buildTimingRow(entry)` allowlist in `templates/.claude/ukit/runtime/hook-telemetry.mjs`; `audit-perf.mjs`'s telemetry aggregation.
- Produces: chain row field `stdinStageMs: number|null`; direct row field `stageMs: number|null`; audit output that reports the exec-vs-stage split. Consumed by TASK-011 only indirectly (it archives reports, not data).

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 6 target files exceeds `maxTargetFiles=3`, and 4
verification commands (3.0 min) are within thresholds. Deliberate dismissal under RULES.md "Task
Gate": the six files are three functional targets (`hook-chain-runner.mjs`,
`hook-telemetry.mjs`, `audit-perf.mjs`) plus the two mandated `.claude/` mirrors and one new
test file. Splitting per-file would either duplicate the same measurement work or create a
wave whose only job is mirroring, which the same-file rule forbids.

Why wave 3 (four dependencies): this task edits the runner, the telemetry writer, AND the
audit script — exactly the files TASK-001, TASK-004, TASK-008 and TASK-006 own in waves 1-2.
TASK-004 is listed because it too may touch the runner, so this task must follow it rather
than share a wave. The measurement it adds is only meaningful once TASK-008's arm path
exists, since that is what makes the stage/exec split observable for non-staging hooks.

Schema constraint (SPEC §3): additive optional fields only. Do not bump
`TELEMETRY_VERSION` and do not rename existing fields — `src/core/hookChainDoctor.js`,
`src/diagnostics/classifyHang.js`, and the liveness suites all read v1 rows.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
