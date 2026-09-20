# TASK-006 — O2+O5: audit snapshot provenance and measured telemetry-append overhead

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#21-#22), §7 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008, FR-011, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make every `audit-perf` snapshot self-describing (when it was taken, over how many
telemetry rows and files) so numbers are never compared across unknown snapshots, add a
findings-level diff tool for two snapshots, and measure the cost of the telemetry append
itself instead of leaving the observability layer's own overhead unmeasured.

## Target Files

- `scripts/perf/audit-perf.mjs` — emit `telemetryRows`/`telemetryFiles` in the JSON report and markdown, and add an append-overhead micro-benchmark area
- `scripts/perf/diff-perf-findings.mjs` — new snapshot diff tool

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | report provenance carries `generatedAt`, `telemetryRows`, `telemetryFiles` | all three present and internally consistent with the fixture row count | fixture root with a seeded telemetry dir |
| 2 | edge | an absent telemetry dir degrades to zero counts without crashing | `telemetryRows: 0`, exit 0, `generatedAt` present | fixture root with no `.ukit/storage/cache/hook-latency/` |
| 3 | regression | append overhead is measured and reported as its own area | a finding/area whose p50 is a finite number, not null | 2 bench iterations |
| 4 | happy | the diff tool reports per-finding status deltas between two snapshots | added/removed/status-changed rows listed for the known fixture pair | two hand-written findings JSON fixtures |
| 5 | edge | a finding present in only one snapshot is reported as added or removed, never as a crash | exit 0 with an explicit added/removed line | asymmetric fixture pair |

## Test Files

- `tests/handoff/cycle42/perfFindings.test.js` — new file (cases 1-3), modelled on the existing `tests/handoff/c33/perfFindings.test.js` invocation style.
- `tests/handoff/cycle42/diffPerfFindings.test.js` — new file (cases 4-5).

## Verification Commands

```bash
node --test tests/handoff/cycle42/perfFindings.test.js
node --test tests/handoff/cycle42/diffPerfFindings.test.js
node scripts/perf/audit-perf.mjs --bench-iterations 2
node scripts/perf/diff-perf-findings.mjs scripts/perf/perf-findings.json scripts/perf/perf-findings.json
```

Runner note: `vitest.config.js` excludes `**/tests/handoff/**`. Both new suites are
`node:test` files under that prefix, so they MUST be invoked with `node --test`; a
`yarn test` run of them collects zero files (exit 1 alone, silent skip when mixed with a
Vitest path).

## Acceptance Criteria

- [ ] All 5 test cases pass with fresh output in the Executor Report.
- [ ] `perf-findings.json` gains top-level `telemetryRows` and `telemetryFiles`; `generatedAt` remains.
- [ ] The append-overhead measurement runs in-process against a temp dir and never touches the real `.ukit/storage/cache/hook-latency/` dataset.
- [ ] `diff-perf-findings.mjs` self-diff prints no deltas and exits 0.
- [ ] Neither tool changes hook runtime behaviour or adds a dependency.
- [ ] `node --test tests/handoff/c33/perfFindings.test.js` still passes.

## Dependencies

- (none)

## Interfaces

- Consumes: `audit-perf.mjs`'s existing four sources (telemetry aggregation, settings structure, micro-benchmark floor, git log) and its `--bench-iterations`/`--telemetry-dir`/`--out`/`--root` flags.
- Produces: JSON report fields `telemetryRows`, `telemetryFiles` (alongside the existing `generatedAt`), consumed by TASK-010's stage/exec split reporting; CLI `node scripts/perf/diff-perf-findings.mjs <a.json> <b.json>`.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 2 target files, 5 test cases, 3 verification
commands (3.0 min) — within thresholds. No violation to dismiss.

Why one task for O2+O5: both are changes to the same file and the same "make the audit
trustworthy about itself" concern. Splitting them would put two tasks in one wave on
`audit-perf.mjs`, which the plan forbids.

Do not add a snapshot-diff mode to `audit-perf.mjs` itself — it takes live measurements, so
diffing belongs in a separate read-only script that can run against archived JSON.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
