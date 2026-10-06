# TASK-002 — Telemetry / exec-ledger / payload-store / omp hook-errors sweeps: rotating scan window (BUG-2)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-002 row), §3 (BUG-1/2), §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 (BUG-2 evidence), §5 FR-002, §8, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Five bounded sweeps use the same head-of-readdir loop
(`for (name of eligibleNames) { if (scanned >= maxEntries) break; … }`), so files past the first
`maxEntries` names are never age-pruned. Measured: `.ukit/storage/cache/hook-latency` holds 201
files / 28 MB with 45 files past the 14-day cutoff (oldest 2026-09-17), lowest expired index 136.
Apply the FR-001 circular-window contract to each sweep, forwarding an injectable `random`,
without changing any cap or protection.

## Target Files

- `template_project/.claude/ukit/runtime/hook-telemetry.mjs` — `sweepTelemetryDir` (sync, :228; loop :249-256) gains `random`; `maybeSweepTelemetryDir` (:277) forwards it.
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` — `sweepExecLedgerDir` (async, :157; loop :182-189) gains `random`; `maybeSweepExecLedgerDir` (:252) forwards it. Receipt-protected names (`.journal`, `.quarantine`, `gate-crash-counter.json`) and `LEDGER_COUNT_CAP_MIN_AGE_MS` (24 h) unchanged.
- `template_project/.claude/ukit/runtime/hook-payload-store.mjs` — `sweepStalePayloadsAsync` (:194; loop :208-215) and `sweepStalePayloads` (:246; loop :260-267) gain `random`; `maybeSweepStalePayloadsAsync` (:228) and `maybeSweepStalePayloads` (:281) forward it.
- `template_project/.omp/hooks/pre/ukit-bridge.js` — `sweepHookErrorsDir` (:451; loop :472-479) gains `random` (its caller at :515 keeps the default).
- `tests/liveness/sweepScanWindow.test.js` (new).

Copy-only, not source edits (gitignored installed twins): `.claude/ukit/runtime/hook-telemetry.mjs`, `.claude/ukit/runtime/execution-ledger.mjs`, `.claude/ukit/runtime/hook-payload-store.mjs`, `.omp/hooks/pre/ukit-bridge.js`.

## Progress

- 2026-10-06T23:08:00+07:00 · milestone: RED sweepScanWindow tests · last-green: none · files: tests/liveness/sweepScanWindow.test.js · drift: none
- 2026-10-06T23:08:00+07:00 · milestone: rotating scan window in 5 sweeps (GREEN) · last-green: 8 suites / 337 tests pass · files: template_project/.claude/ukit/runtime/hook-telemetry.mjs, template_project/.claude/ukit/runtime/execution-ledger.mjs, template_project/.claude/ukit/runtime/hook-payload-store.mjs, template_project/.omp/hooks/pre/ukit-bridge.js, tests/liveness/sweepScanWindow.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `each sweep removes an expired file that sorts after the first maxEntries names` (`it.each` over telemetry / exec-ledger / payload sync / payload async / omp hook-errors) | `removed >= 1` and every removed name is from the expired set; RED on pre-fix code (`removed === 0`) | 200 fresh files `a000..a199` + 40 expired `z000..z039` (mtime older than that sweep's age window, e.g. telemetry 15 d, ledger 31 d, payload 2 h, hook-errors past its `maxAgeMs`), `maxEntries: 128`, `maxFiles` large enough that overflow = 0, `random: () => 0.9`; file extension matching each sweep's eligibility filter |
| 2 | unit (happy) | `each sweep with L <= maxEntries scans all and removes only expired` | `scanned === L`, `removed === expiredCount` | 10 fresh + 4 expired |
| 3 | edge (protection) | `exec-ledger window never removes receipt-protected names nor files younger than 24 h under count cap` | `a.journal`, `b.quarantine`, `gate-crash-counter.json` and all <24 h files remain; only ≥24 h files evicted | 300 ledger files (half 2 h old, half 2 d old) + protected names, `maxFiles: 100`, `random: () => 0.5` |
| 4 | edge (malformed input) | `random() returning NaN / 1 / -1 never throws and scans min(maxEntries, L)` | `scanned === 128` for L = 240 | fixture of case 1 |
| 5 | edge (missing dir) | `each sweep on a non-existent dir returns removed 0 without throwing` | `removed === 0` | non-existent path |
| 6 | unit | `maybe* wrappers forward random to the sweep` | `maybeSweepTelemetryDir(dir, { probability: 1, random: () => 0.9 })` removes a far expired file | fixture of case 1 (telemetry) |

## Test Files

- `tests/liveness/sweepScanWindow.test.js` (new) — mirror `tests/liveness/c22SweepCountCap.test.js` structure: vitest imports, namespace imports from `../../template_project/.claude/ukit/runtime/{hook-telemetry,execution-ledger,hook-payload-store}.mjs` and `../../template_project/.omp/hooks/pre/ukit-bridge.js`, `mkTmp` via `fs.mkdtempSync(path.join(os.tmpdir(), …))`, `fs.utimesSync` to age files, `afterEach` cleanup of tmp dirs created by the test.

## Verification Commands

```bash
yarn vitest run tests/liveness/sweepScanWindow.test.js tests/liveness/c22SweepCountCap.test.js tests/liveness/laneBBounds.test.js tests/liveness/hangScenarios.test.js tests/hooks/hookTelemetry.test.js tests/hooks/executionLedgerCli.test.js tests/hooks/ompHookBridge.test.js tests/hooks/task008StagingSessionCodex.test.js
for f in hook-telemetry.mjs execution-ledger.mjs hook-payload-store.mjs; do cp template_project/.claude/ukit/runtime/$f .claude/ukit/runtime/$f && cmp template_project/.claude/ukit/runtime/$f .claude/ukit/runtime/$f || exit 1; done
cp template_project/.omp/hooks/pre/ukit-bridge.js .omp/hooks/pre/ukit-bridge.js && cmp template_project/.omp/hooks/pre/ukit-bridge.js .omp/hooks/pre/ukit-bridge.js
```

No lint/typecheck script exists in `package.json` (stated, not omitted).

## Acceptance Criteria

- [ ] All Test Cases pass; case 1 RED output on pre-fix code captured in the Executor Report (per sweep).
- [ ] All caps/ages/probabilities/protections unchanged (reviewer diff check: only the scan loop, the new `random` option and its forwarding change).
- [ ] `sweepTelemetryDir` / `sweepStalePayloads` stay synchronous; async ones stay async.
- [ ] Existing suites in Verification pass unmodified.
- [ ] All four installed twins `cmp` exit 0.

## Dependencies

- none

## Interfaces

- Consumes: (none)
- Produces: `sweepTelemetryDir(dir, { …existing, random = Math.random })` (sync), `maybeSweepTelemetryDir(dir, { probability, random, ...options })`; `sweepExecLedgerDir(dir, { …existing, random })` (async), `maybeSweepExecLedgerDir`; `sweepStalePayloads(dir, { …existing, random })` (sync), `sweepStalePayloadsAsync(dir, { …existing, random })`, both `maybe*` wrappers; `sweepHookErrorsDir(dir, { …existing, random })` (async). Return shapes unchanged. TASK-003 does not touch `hook-telemetry.mjs` (it only calls the existing `recordHookTiming`).

---

## Discussion

### 2026-10-06 · planner · claude-opus-5-5
- Same window formula as TASK-001: `start = L > maxEntries ? clamp(floor(finite(random()) * L), 0, L-1) : 0`; iterate `eligibleNames[(start + i) % L]` for `i < min(maxEntries, L)`. Five copies of ~5 lines; a shared helper was rejected because these files are standalone shipped runtime modules (omp bridge cannot import `.claude` runtime safely) and a helper would create a cross-task file.
- `maybeSweepStalePayloads(dir, { probability: 0.5, random: () => 0 })` in `tests/hooks/ompHookBridge.test.js` already passes `random`; forwarding it gives `start = 0` — compatible.
- `tests/liveness/c22SweepCountCap.test.js`, `laneBBounds.test.js` and `ompHookBridge.test.js` assert counts/bounds, not names, so they must stay green **unmodified**. They are read-only for this task (TASK-001 verifies against c22 in the same wave).
- Size dismissal: four runtime files is above the usual single-file slice, but every edit is the identical ~5-line loop change plus option forwarding with one shared test file; splitting would create four tasks sharing one test file and one contract. Validator result 2026-10-06: `VERDICT: needs_breakdown` / `REASON: target-file-count: 5 target files exceeds maxTargetFiles=3` — **dismissed** for the reason above (one mechanical contract, ~5 lines per file, one test file; a split would only add review overhead and a shared-test-file collision).
- Telemetry evidence: 201 files / 28 MB; 45 files > 14 d; per-file cap 512 KB so the dir can reach ~100 MB while still holding expired files.



## Executor Report
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: (pre-fix code, `yarn vitest run tests/liveness/sweepScanWindow.test.js`; 10 failed | 31 passed; each failure is `AssertionError: expected 0 to be greater than or equal to 1` i.e. removed === 0)
```
   1       Tests  10 failed | 31 passed (41)
   1  FAIL  tests/liveness/sweepScanWindow.test.js > FR-002 rotating scan window > 'exec-ledger': removes an expired file that sorts after the first maxEntries names
   1  FAIL  tests/liveness/sweepScanWindow.test.js > FR-002 rotating scan window > 'omp hook-errors': removes an expired file that sorts after the first maxEntries names
   1  FAIL  tests/liveness/sweepScanWindow.test.js > FR-002 rotating scan window > 'payload async': removes an expired file that sorts after the first maxEntries names
   1  FAIL  tests/liveness/sweepScanWindow.test.js > FR-002 rotating scan window > 'payload sync': removes an expired file that sorts after the first maxEntries names
   1  FAIL  tests/liveness/sweepScanWindow.test.js > FR-002 rotating scan window > 'telemetry': removes an expired file that sorts after the first maxEntries names
   1  FAIL  tests/liveness/sweepScanWindow.test.js > exec-ledger protections hold under the window > maxEntries 128: never removes receipt-protected names nor files younger than 24h under count cap
   1  FAIL  tests/liveness/sweepScanWindow.test.js > maybe* wrappers forward random to the sweep > maybeSweepExecLedgerDir
   1  FAIL  tests/liveness/sweepScanWindow.test.js > maybe* wrappers forward random to the sweep > maybeSweepStalePayloads
   1  FAIL  tests/liveness/sweepScanWindow.test.js > maybe* wrappers forward random to the sweep > maybeSweepStalePayloadsAsync
   1  FAIL  tests/liveness/sweepScanWindow.test.js > maybe* wrappers forward random to the sweep > maybeSweepTelemetryDir
   1 AssertionError: expected 0 to be greater than 0
   6 AssertionError: expected 0 to be greater than or equal to 1
   1 ⎯⎯⎯⎯⎯⎯ Failed Tests 10 ⎯⎯⎯⎯⎯⎯⎯
```
Verification Output:
```
$ yarn vitest run tests/liveness/sweepScanWindow.test.js tests/liveness/c22SweepCountCap.test.js tests/liveness/laneBBounds.test.js tests/liveness/hangScenarios.test.js tests/hooks/hookTelemetry.test.js tests/hooks/executionLedgerCli.test.js tests/hooks/ompHookBridge.test.js tests/hooks/task008StagingSessionCodex.test.js
 ✓ tests/hooks/ompHookBridge.test.js (123 tests)
 ✓ tests/liveness/hangScenarios.test.js (20 tests)
 ✓ tests/hooks/task008StagingSessionCodex.test.js (12 tests)
 ✓ tests/hooks/hookTelemetry.test.js (21 tests)
 ✓ tests/liveness/laneBBounds.test.js (16 tests)
 ✓ tests/liveness/sweepScanWindow.test.js (41 tests)
 ✓ tests/hooks/executionLedgerCli.test.js (98 tests)
 ✓ tests/liveness/c22SweepCountCap.test.js (6 tests)
 Test Files  8 passed (8)
      Tests  337 passed (337)
EXIT 0
$ cp+cmp twins (hook-telemetry.mjs, execution-ledger.mjs, hook-payload-store.mjs)  -> twins1 ok
$ cp+cmp .omp/hooks/pre/ukit-bridge.js -> cmp exit 0
```
Status: PASS
Note: Worktree had no gitignored installed twins, so the first verification run failed only the live/template bridge parity test in ompHookBridge.test.js (ENOENT); after the task's own cp/cmp step (mkdir -p of .claude/ukit/runtime and .omp/hooks/pre first) the full run passed. Twins are gitignored and not committed; orchestrator must copy the 4 template files to the main checkout twins. Design: eligibleNames filtered first in payload sweeps too (so foreign names do not consume the window); `scanned` there now counts eligible names only. Window = start from clamped finite random() (0 if non-finite), min(maxEntries, L) names, circular. Test files only modified: new tests/liveness/sweepScanWindow.test.js (41 tests incl. NaN/1/-1/Infinity random, missing dir, ledger protections at maxEntries 1000 and 128, 4 maybe* wrappers).

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5-5 (config handoff.reviewer.model = unic-smart)
EXECUTOR_MODEL: claude-sonnet-5-5 (Claude Code / feature-implementer) — differs, isolation OK
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN: PASS
  command: task §Verification Commands (8 vitest files) + cmp of 4 installed twins
  result: 8 files / 337 pass / 0 fail; all 4 twins cmp-identical. RED reproduced independently: new test vs 21164f7e source in a temp worktree -> 10 failed / 31 passed, same failures as RED_OUTPUT.
TEST_PLAN_COVERAGE: all-followed (cases 1-6; edge: NaN/1/-1/Infinity random, missing dir, ledger protections at maxEntries 128 and 1000)
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/liveness/sweepScanWindow.test.js:141-174 — "maybe* wrappers forward random" asserts only removed >= 1; if a wrapper dropped `random`, the inner Math.random window still hits the z-block ~70% of runs, so a forwarding regression shows up as a flake, not a deterministic failure. Assert the exact removed set for start=floor(0.9*240)=216 (z016..z039 -> removed === 24) instead.
    - tests/liveness/sweepScanWindow.test.js:151 — `expect(expiredNames.size).toBe(40)` checks fixture size only (always true); drop it or replace with a removed-names-subset check as in case 1.
    - tests/liveness/sweepScanWindow.test.js:84-92 — RED for case 1 depends on readdir returning a*** before z*** (true on APFS tmpdir, where it was reproduced); on hash-ordered filesystems (ext4 CI) pre-fix code may pass by chance. GREEN side is robust. Informational.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Diff limited to the scan loop, the `random` option and its forwarding; caps, ages, receipt protections, 24 h floor and sync/async shapes unchanged. Payload `scanned` now counts only eligible .json/.tmp names — safe: stat calls stay <= maxEntries (old code also skipped stat for foreign names), and no production code reads `scanned` (only tests assert <= maxEntries, still green).
