# TASK-009 — CLI `ukit telemetry`: collect / status / digest / export-support / import

- Status: `ready`
- Size: `M`
- Wave: `5`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR09, §8, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

New `src/cli/commands/telemetry.js` + `src/cli/index.js` dispatch:
`ukit telemetry collect` (runs ingestStoredTelemetry → flush → optional
projectSupport at canary+), `status [--json]` (stage, segments, counters,
support lag, crashes), `digest [--json]` (rebuildIndex → anomalies +
digest markdown), `export-support` (projectSupport now), `import <path>`
(validateSupportBundle). Exit 0 success / 2 typed failure.

## Target Files

- `src/cli/commands/telemetry.js` — NEW: `runTelemetry({projectRoot,packageRoot?,argv})`; subcommand dispatch + help; `--json` on status/digest.
- `src/cli/index.js` — add `telemetry` command dispatch line (follow existing `runMetrics` pattern).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `status` on seeded segments → counts line + exit 0 | segment/record counters nonzero; `stage` printed | tmp root with sealed+active |
| 2 | unit | `status --json` → parseable JSON with declared keys | JSON.parse succeeds; keys: stage,segments,counters,support_lag_ms,crashes | same root |
| 3 | edge-empty | `status` on empty root | zero counts + `unknown` lag; exit 0 | empty tmp root |
| 4 | unit | `collect` ingests fixture rows → coverage printed | emitted>0; cursor advanced | seeded hook-latency |
| 5 | edge-typed-failure | `collect` with unwritable observability root | typed degrade line; exit 2 | chmod-0 root |
| 6 | unit | `digest` prints `## anomalies` section + trace digests | markdown contains sections; bounded size | seeded summaries |
| 7 | unit | `import <bad.zip>` → typed reason, exit 2 | `ok:false` reason surfaced verbatim-ish | forged bad bundle |
| 8 | edge-unknown | `ukit telemetry bogus` | usage; exit 1 | — |

## Test Files

- `tests/cli/telemetryCommand.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/cli/telemetryCommand.test.js
npx vitest run tests/cli tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; cli + observability suites green.
- [ ] `ukit help` lists the command (update help block in cli/index.js).
- [ ] No raw paths/secrets in any output line (pseudonyms only — projector contract).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-004 (`readCrashReports` imported by status), TASK-005 (`getRecorder`, `recorderHealth`), TASK-006 (`ingestStoredTelemetry`)

## Interfaces

- Consumes: `getRecorder`/`recorderHealth`/`startLifecycle` (TASK-005), `ingestStoredTelemetry` (TASK-006), `projectSupport` (support/projector.js), `validateSupportBundle` (support/import.js), `rebuildIndex`/`renderTraceDigest`/`summarizeTrace` (analytics/*), `readCrashReports` (TASK-004).
- Produces: `runTelemetry` CLI surface; consumed by users + TASK-012 scheduling entry point.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
`export-support` at stage<canary must still work when invoked explicitly by a human — the seam gate governs *automatic* projection; a manual CLI export is an explicit user act. If reviewer disagrees, gate it and print `skipped/stage_off` with the typed reason instead — pick one, keep typed output either way.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
