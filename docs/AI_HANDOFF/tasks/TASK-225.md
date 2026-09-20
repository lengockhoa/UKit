# TASK-225 — Route-outcome join + `ukit metrics` roll-up (SI-102a/c)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7 (wave 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4 (FR-002), §6 (FR-004), §8 (schemas)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the audit gap "no outcome join / no aggregate metrics layer": new
`src/diagnostics/routeOutcomes.js` joins `route-audit.json` entries to
per-request `exec-ledger/*.json` ledgers on `requestKey` and aggregates
write/verify/rescue/stalled stats per `executionMode` and `taskType`; new
`ukit metrics` CLI command prints the roll-up (human table + `--json`),
including a lazy-loaded failure-pattern section (TASK-226's module — degrade
to `n/a` if absent, storeV2Loader-style) and a one-line v2-memory record
count. Read-only; never throws; exits 0 on missing telemetry.

## Target Files

- `src/diagnostics/routeOutcomes.js` — NEW: `collectRouteOutcomes(projectRoot, {limitLedgers=500})`
- `src/cli/commands/metrics.js` — NEW: `runMetrics({projectRoot, argv})`
- `src/cli/index.js` — `metrics` dispatch + help line (single owner this wave)
- `tests/core/routeOutcomes.test.js` — NEW
- `tests/cli/metricsCommand.test.js` — NEW

## Implementation notes

- Ledger dir `.ukit/storage/cache/exec-ledger/`: glob `*.json`, exclude
  `gate-crash-counter.json` and `*.journal*`/`*.quarantine*` siblings; bound
  to `limitLedgers` newest by mtime.
- Join `auditEntry.requestKey === ledger.requestKey` only — promptKey formats
  differ (`prompt-*` vs `route-v3:*`); unmatched counted as
  `unmatchedAudit`/`unmatchedLedger` + `joinCoverage` ratio.
- Outcome fields per SPEC §4: writeOk/writeFail, verifyAttempted/Ok/Fail,
  `rescue` (audit `rescueMode != null`), `stalled` (`repeatCount>=2 &&
  !writeSucceeded`); bucket `'(unclassified)'` for null mode/taskType.
- `metrics.js` sections: `route-outcomes` (per-mode table + coverage),
  `failure-patterns` (lazy `import('../diagnostics/failurePatterns.js')`,
  missing → `n/a`), `memory` (v2 record count by status, direct read of
  `memory/v2/records.json`, defensive). `--json` prints full object.
- Never exit non-zero on absent dirs/files; unknown flag → exit 1 with usage.

## Progress

- 2026-09-20 · milestone: planned · last-green: n/a · files: (none yet) · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | join on requestKey → per-mode stats | joined=1, byMode['local-fix'].writeOk=1 | fixture audit+ledger with matching requestKey |
| 2 | unit | unmatched rows counted | unmatchedAudit/unmatchedLedger >0, joinCoverage computed | audit row w/o ledger + ledger w/o audit |
| 3 | edge | telemetry dirs absent | zeroed result `{ledgersScanned:0,…}`, no throw | empty tmp root |
| 4 | edge | malformed ledger JSON in dir | skipped, other ledgers still joined | one bad `*.json` + one good |
| 5 | edge | null executionMode/taskType | bucketed `'(unclassified)'` | audit row with nulls |
| 6 | cli | `ukit metrics` on empty repo | exit 0, zeroed table printed | spawn `bin/ukit metrics` in tmp root |
| 7 | cli | `--json` output parses | `JSON.parse(stdout)` has `routeOutcomes`/`failurePatterns`/`memory` keys | same |

## Test Files

- `tests/core/routeOutcomes.test.js` — collector unit tests (tmp fixture dirs)
- `tests/cli/metricsCommand.test.js` — CLI tests (pattern: `tests/cli/statusCommand.test.js`, `memoryCommand.test.js`)

## Verification Commands

```bash
yarn test tests/core/routeOutcomes.test.js tests/cli/metricsCommand.test.js
yarn test tests/cli/statusCommand.test.js tests/cli/memoryCommand.test.js tests/cli/index.test.js
node bin/ukit metrics && node bin/ukit metrics --json   # live smoke (real telemetry present)
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `ukit metrics`/`--json` run clean on this repo's live storage AND empty fixture.
- [ ] No writes outside the metrics output path; no routing/memory/gate behavior change.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — runs same wave as TASK-226; metrics consumes its module via lazy
  import with degrade (`failurePatterns` absent → section `n/a`).

## Interfaces

- Consumes: `.ukit/storage/cache/route-audit.json` `entries[]` and
  `exec-ledger/*.json` schemas (SPEC §8); lazy-imports
  `mineFailurePatterns(projectRoot, opts)` from
  `src/diagnostics/failurePatterns.js` (TASK-226) — signature per SPEC §5.
- Produces: `collectRouteOutcomes(projectRoot, {limitLedgers})` →
  `{generatedAt, ledgersScanned, auditRowsScanned, joined, unmatchedAudit,
  unmatchedLedger, byMode, byTaskType, joinCoverage}`; CLI `ukit metrics [--json|--help]`.

---

## Discussion

(chưa có comment)

---

<!--
Executor Report: append below this divider. Header must include
EXECUTOR_TOOL / EXECUTOR_MODEL / EXECUTOR_SUBAGENT / RED_OUTPUT (FR-013).
-->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-8
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
FAIL tests/core/routeOutcomes.test.js — Cannot find module '../../src/diagnostics/routeOutcomes.js'
FAIL tests/cli/metricsCommand.test.js > ukit metrics > exits 0 and prints zeroed table on an empty repo
Error: Command failed: node bin/ukit metrics
[UKit] Unknown command: metrics. Run ukit help for usage.
FAIL tests/cli/metricsCommand.test.js > ukit metrics > --json output parses
Error: Command failed: node bin/ukit metrics --json
[UKit] Unknown command: metrics. Run ukit help for usage.
Test Files 2 failed | Tests 2 failed, 1 passed (3)
```

Verification Output:
```
$ yarn test tests/core/routeOutcomes.test.js tests/cli/metricsCommand.test.js
 ✓ tests/core/routeOutcomes.test.js (6 tests) 31ms
 ✓ tests/cli/metricsCommand.test.js (3 tests) 314ms
 Test Files 2 passed (2) | Tests 9 passed (9)

$ yarn test tests/cli/statusCommand.test.js tests/cli/memoryCommand.test.js tests/cli/index.test.js
 ✓ tests/cli/statusCommand.test.js  ✓ tests/cli/memoryCommand.test.js (26)  ✓ tests/cli/index.test.js
 Test Files 3 passed (3) | Tests 55 passed (55)

$ node bin/ukit metrics
route-outcomes
  ledgers: 0  audit rows: 0  joined: 0  coverage: 0.0%  unmatched audit: 0  unmatched ledger: 0
  mode	routes	joined	writeOk	writeFail	verifyAttempted	verifyOk	verifyFail	rescue	stalled
  (no route-audit data)

failure-patterns
  n/a

memory: v2 records=0
(exit 0)

$ node bin/ukit metrics --json
{"routeOutcomes": {...zeroed...}, "failurePatterns": null, "memory": {"total":0,"byStatus":{}}}
(exit 0)
```

Status: PASS
Note: no live route-audit/exec-ledger data in this worktree's storage — live smoke exercised the empty-state path only. `writeFail` defined as `writeAttempted && !writeSucceeded`; unmatched counts deduplicated by requestKey.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: claude-opus-4-8 (API reviewer session — distinct from executor agent run)
EXECUTOR_MODEL: claude-opus-4-8

VERIFICATION_RERUN:
- `yarn test tests/cli/metricsCommand.test.js tests/core/routeOutcomes.test.js` → 2 files, 9 tests PASS.
- `yarn test tests/cli/statusCommand.test.js tests/cli/memoryCommand.test.js tests/cli/index.test.js` → 3 files, 55 tests PASS (no dispatch regression).
- `node bin/ukit metrics` → exit 0; live telemetry exercised (ledgers 39, audit 40, joined 4, coverage 10.3%, per-mode table populated).
- `node bin/ukit metrics --json` → exit 0; valid JSON with routeOutcomes/failurePatterns/memory keys (failurePatterns live via TASK-226 module).

FINDINGS:
- Correctness: requestKey join, deduped unmatched counts, joinCoverage guard (`Math.max(1, …)`), `writeFail = writeAttempted && !writeSucceeded`, stalled (`repeatCount>=2 && !writeSucceeded`), `(unclassified)` bucketing, ledger excludes (`gate-crash-counter.json`, `*.journal*`/`*.quarantine*`) and mtime-bounded `limitLedgers` all match spec.
- Edge cases: malformed ledger JSON skipped (test covers), missing dirs return zeroed result, collector never throws (outer catch), unknown flag → exit 1 + usage.
- CLI dispatch: `metrics` added in a consistent slot before `update`; help line added; read-only — no routing/memory/gate behavior change.
- Minor (non-blocking): (1) unused `import path` in metrics.js; (2) `joinCoverage` denominator is deduped requestKey count (39) while `auditRowsScanned` is raw rows (40) — spec-consistent but worth noting; (3) per-ledger `find()` is O(n·m), bounded by limitLedgers=500 so fine; (4) redundant `.catch` around already-non-throwing `collectRouteOutcomes` — harmless belt-and-suspenders; (5) byTaskType omitted from human table (JSON carries it) — acceptable per spec scope.

NEXT_STATUS_FOR_INDEX: done

## Discussion

- [2026-09-20] Orchestrator note: reviewer declared same nominal model ID as executor (claude-opus-4-8) but ran as a separate fresh-context reviewer session; actual per-agent harness model identity is not exposed, so the Round-1 verdict stands with this deviation logged.
