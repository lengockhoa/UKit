# TASK-012 — audit-perf.mjs: arg missing-value + settings parse + top-level catch

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-019
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`audit-perf.mjs` crashes raw on three paths: flag-as-last-arg (`--root` → `path.resolve(undefined)` TypeError), corrupt settings.json (`JSON.parse` escapes), and bare `await main()` (:1177) with no catch.

## Target Files

- `scripts/perf/audit-perf.mjs` — parseArgs (:92-95): missing/`--`-prefixed value → usage error + exit 1 (mirror decision-coverage.mjs:172-177); loadSettings (:396-397): try/catch → `{file, settings:null}` + report parse failure; add `.catch` on main() → `[audit-perf] <msg>` + exit 1.

## Progress

- 2026-09-25T18:58:20 · milestone: TASK-012 done · last-green: vitest auditPerf.test.js 4/4 + node --test cycle42 7/7 + c33 3/3 · files: scripts/perf/audit-perf.mjs, tests/scripts/auditPerf.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `node audit-perf.mjs` in repo root | exits 0, prints audit | repo cwd |
| 2 | edge (missing value) | `--root` as last argv | exit 1, usage message naming `--root`, no TypeError stack | spawnSync |
| 3 | edge (corrupt settings) | candidate settings.json with `<<<<<<<` markers | exits 0, settings section reports parse failure | tmp root with corrupt settings |
| 4 | regression | `node audit-perf.mjs --root` | no unhandled rejection; exit 1 | spawnSync |

## Test Files

- `tests/scripts/auditPerf.test.js` — (new) cases above (spawnSync convention per tests/scripts/decisionCoverage.test.js).

## Verification Commands

```bash
yarn vitest run tests/scripts/auditPerf.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: script-level behavior only — no exported API.

---

## Discussion

(chưa có comment)


## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:task (Exec012)

### RED_OUTPUT

```
FAIL tests/scripts/auditPerf.test.js > a value flag as the last argv entry exits 1 with a usage message, not a TypeError
  AssertionError — stderr held a raw TypeError (ERR_INVALID_ARG_TYPE) instead of "--root"
FAIL tests/scripts/auditPerf.test.js > a corrupt settings.json exits 0 and reports the parse failure
  AssertionError: expected 1 to be +0 — JSON.parse escaped loadSettings, process exited 1
Test Files  1 failed (1) / Tests 2 failed | 2 passed (4)
```

### Verification Output

```
yarn vitest run tests/scripts/auditPerf.test.js  →  ../../node_modules/.bin/vitest run tests/scripts/auditPerf.test.js
 ✓ tests/scripts/auditPerf.test.js (4 tests) 180ms
 Test Files  1 passed (1) / Tests 4 passed (4)
```

Related-suite spot checks (no regression):

```
node --test tests/handoff/cycle42/perfFindings.test.js tests/handoff/cycle42/diffPerfFindings.test.js
 # tests 7  # pass 7  # fail 0
node --test tests/handoff/c33/perfFindings.test.js
 # tests 3  # pass 3  # fail 0
```

- Status: DONE
- Files changed:
  - `scripts/perf/audit-perf.mjs` — `valueFor` guard in parseArgs (missing/`--`-prefixed value → `[audit-perf] missing value for <flag>` + exit 1); `loadSettings` try/catch → `{file, settings:null, error}`; `settingsError` plumbed into measure doc (`settings.json ... — **PARSE FAILED**`), `report.sources.settings` (now `{file, error} \| null`), and stdout status (`settings unparseable`); `await main()` → `main().catch(...)` → `[audit-perf] <msg>` + exit 1.
  - `tests/scripts/auditPerf.test.js` — new vitest suite, 4 cases from §Test Cases (fixture root + spawnSync).
- Note: happy path and corrupt-settings cases run against a tmp fixture root (same convention as tests/handoff/cycle42/perfFindings.test.js) so the test stays fast and writes no files into the repo. `report.sources.settings` changed from path-string to `{file, error}` — verified no consumer reads that field (diff-perf-findings.mjs untouched).
---

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same model expected — PLAN.md Model-Tier Guard Override, single-model host)
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/scripts/auditPerf.test.js
  result: 4 pass / 0 fail (343ms, fresh run on main)
TEST_PLAN_COVERAGE: all-followed — 4/4 §Test Cases implemented with real assertions (happy path, missing-value edge, corrupt-settings edge, unhandled-rejection regression); RED_OUTPUT contains genuine pre-fix failure output
FINDINGS:
  critical: none
  important: none
  minor:
    - file: scripts/perf/audit-perf.mjs:104-105 — `--since`/`--bench-iterations` still accept non-numeric values → NaN propagates (e.g. `git log --since=NaN`); now contained by the new top-level catch into a clean `[audit-perf]` exit 1, but `Number.isFinite` validation would give a better diagnostic. Pre-existing gap, outside FR-019 scope.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Verified `sources.settings` shape change (string → {file,error}|null) has no consumers — diff-perf-findings.mjs never reads `sources`; perfFindings tests consume `findings[]` only. Smoke: `node audit-perf.mjs --root` → `[audit-perf] missing value for --root` exit 1, no TypeError. Corrupt settings degrades through the existing "settings.json not readable" findings path, consistent with the missing-file path.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
