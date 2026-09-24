# TASK-010 — Audit: scripts toolchain

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,f), FR-003; §6 row TASK-010
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all `scripts/` — `index/{build-index,query-index,refresh-index}.mjs`,
`install/sync-installed-mirror.mjs`, `docs/render-instructions.mjs`,
`release/verify-release.mjs`, `skill/audit-skill.mjs`, `bug/triage.mjs`,
`audit/decision-coverage.mjs`, `perf/{audit-perf,diff-perf-findings}.mjs`,
`bench/{runGold,outline-savings,parallel-agents,v3-ceremony}.mjs` + `goldTasks.json`,
`perf-findings.json`, `perf-measure.md` — for hangs without timeouts, wrong exit
codes, stale generated artifacts/docs, dead scripts, and arg-parsing bugs; fix real
defects with regression tests.

## Target Files

- `scripts/**/*.mjs`, `scripts/bench/goldTasks.json`, `scripts/perf/perf-findings.json`, `scripts/perf/perf-measure.md` — audit scope; edit only files with confirmed defects

## Progress

- 2026-09-24T10:40:56+0700 · milestone: audit+fixes+tests green · last-green: `yarn vitest run tests/audit/scriptsToolchain.test.js tests/scripts/benchSkeleton.test.js tests/scripts/decisionCoverage.test.js tests/scripts/parallelAgentsTimeout.test.js tests/scripts/verifyReleaseTimeout.test.js tests/cli/index.test.js tests/consistency/installedMirrorSync.test.js` → 61/61 pass · files: scripts/index/{build-index,query-index,refresh-index}.mjs, scripts/bug/triage.mjs, scripts/skill/audit-skill.mjs, scripts/bench/{runGold,parallel-agents,v3-ceremony,outline-savings}.mjs, scripts/audit/decision-coverage.mjs, scripts/perf/audit-perf.mjs, tests/audit/scriptsToolchain.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `verify-release.mjs` (non-post-publish path) runs its step list and reports pass/fail per step with bounded per-step timeout | each step bounded by `STEP_TIMEOUT_MS`; failure exits non-zero | dry invocation / mocked step |
| 2 | edge (boundary/hang) | every script that spawns children (`verify-release`, `runGold`, `parallel-agents`, `audit-perf`) passes an explicit timeout + killSignal — no unbounded spawn | static check: no `spawn(`/`execFile(` without timeout in scope | grep/AST over `scripts/**` |
| 3 | edge (malformed input) | `build-index.mjs`/`refresh-index.mjs` on a repo with unreadable/corrupt source file → logs the file, continues or exits non-zero with message — never silent partial index | named failure or completed index with logged skips | fixture repo with 1 corrupt file |
| 4 | edge (drift) | `sync-installed-mirror.mjs --check` (or dry-run) reports current `.claude/ukit` vs `template_project/.claude/ukit` drift accurately — including `detectProjectContext.js` present only in installed mirror | drift report matches `diff -rq` ground truth | run both, compare |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/scriptsToolchain.test.js` — new file for cases 1–5.
- Existing coverage: `tests/scripts/{benchSkeleton,decisionCoverage,parallelAgentsTimeout,verifyReleaseTimeout}.test.js`, `tests/scripts/skill/`, `tests/cli/index.test.js`, `tests/consistency/installedMirrorSync.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/scriptsToolchain.test.js tests/scripts/benchSkeleton.test.js tests/scripts/decisionCoverage.test.js tests/scripts/parallelAgentsTimeout.test.js tests/scripts/verifyReleaseTimeout.test.js tests/cli/index.test.js tests/consistency/installedMirrorSync.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `src/render/*` (TASK-009), `src/index/*` (TASK-007), `src/core/*` — read-only; do not edit `src/` files here.
- Produces: CLI script contracts used by `package.json` scripts (`index:build`, `docs:render`, `release:verify`, `bug:triage`, `skill:audit`) — flags and exit codes must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
`verify-release.mjs` already carries the BUG-C22-20 bounded-spawn pattern — use it as
the reference and check the bench/perf scripts for the same class. `goldTasks.json` /
`perf-findings.json` are data files: audit = staleness/schema validity, not re-running
benchmarks. `sync-installed-mirror.mjs` is the arbiter for the `detectProjectContext.js`
mirror drift noted in TASK-009/012.

---


<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec010)
- STATUS: PASS

### Per-file findings (FR-001 — every file in scope read)

| File | Finding |
|------|---------|
| `scripts/index/build-index.mjs` | DEFECT: `--root` missing value silently indexed cwd; unknown flags ignored; unreadable files silently skipped by parse worker (silent partial index); errors surfaced as UnhandledPromiseRejection. FIXED. |
| `scripts/index/query-index.mjs` | DEFECT: `parseIndexArgs` throw → unhandled rejection stack; silent partial index on rebuild path. FIXED (try/catch + unreadable logging). |
| `scripts/index/refresh-index.mjs` | DEFECT: same `readFlagValue` missing-value bug; unreadable hinted/discovered files silently dropped. FIXED. |
| `scripts/bug/triage.mjs` | DEFECT: `--root <dir>` value was joined into the bug signature (`signature: /path TypeError…`); unknown `--flags` silently dropped; unhandled rejection on error. FIXED. |
| `scripts/skill/audit-skill.mjs` | DEFECT: malformed JSON on stdin → unhandled rejection stack; extra args silently ignored. FIXED. |
| `scripts/install/sync-installed-mirror.mjs` | Clean. `--check` verified accurate against a fixture (create/update/mirror-only); apply converges to clean re-check. Planner note re `detectProjectContext.js` is stale — that file lives in `src/context/`, not the mirror. |
| `scripts/docs/render-instructions.mjs` | Clean — strict flags, exit 2 usage, try/catch. |
| `scripts/release/verify-release.mjs` | Clean — BUG-C22-20 bounded-spawn pattern already in place (watchdog + SIGKILL + detached group). |
| `scripts/bench/runGold.mjs` | DEFECT: unknown flags silently ignored; missing flag value consumed next flag or defaulted. FIXED (strict parse, exit 2). |
| `scripts/bench/parallel-agents.mjs` | DEFECT: unknown args silently ignored (i+=2 stride skipped every other arg); missing value silently kept default. FIXED (strict parse → fail()). Level deadline already bounded (BUG-C22-21). |
| `scripts/bench/v3-ceremony.mjs` | DEFECT: unknown flags silently ignored. FIXED (exit 2). |
| `scripts/bench/outline-savings.mjs` | DEFECT: `--limit` missing value → NaN limit → misleading "no matches"; `--root` missing value → silent cwd; unhandled rejection on error. FIXED. |
| `scripts/bench/goldTasks.json` | Clean — valid JSON array, 5 cases, schema matches `runGoldCase` fields. |
| `scripts/audit/decision-coverage.mjs` | DEFECT: `--root`/`--allowlist`/`--extra-scan` missing value → `path.resolve(undefined)` TypeError crash; a following `--flag` was swallowed as the value. FIXED (exit 2). |
| `scripts/perf/audit-perf.mjs` | DEFECT (hang): `spawnSync` in `benchSpawn` and `execFileSync` git log had NO timeout — a wedged hook script hung the whole audit (RED: test-side ETIMEDOUT at 60s). FIXED: `SPAWN_TIMEOUT_MS` (default 60s, `UKIT_PERF_SPAWN_TIMEOUT_MS` override) + `killSignal: 'SIGKILL'` on both call sites. |
| `scripts/perf/diff-perf-findings.mjs` | Clean — arg count check, snapshot validation, exit 2 contract. |
| `scripts/perf/perf-findings.json` | Clean — schema `ukit-perf-findings/1`, consistent with producer. Snapshot data file; staleness is inherent (documented in-file via generatedAt/provenance). |
| `scripts/perf/perf-measure.md` | Clean — generated appendix matching perf-findings.json provenance. |

### RED_OUTPUT (pre-fix run, 12 failed / 5 passed, 123.6s)

```text
FAIL tests/audit/scriptsToolchain.test.js > arg-parsing regressions (case 5) > v3-ceremony: unknown flag exits non-zero instead of silently ignoring it
AssertionError: expected +0 not to be +0
FAIL tests/audit/scriptsToolchain.test.js > arg-parsing regressions (case 5) > decision-coverage: --root without a value exits 2, not a TypeError crash
AssertionError: expected 1 to be 2
FAIL tests/audit/scriptsToolchain.test.js > arg-parsing regressions (case 5) > outline-savings: --limit without a value exits non-zero, not a silent default
AssertionError: expected +0 not to be +0
FAIL tests/audit/scriptsToolchain.test.js > audit-perf bounded spawns (case 5) > a wedged hook script is killed by the spawn timeout instead of hanging the audit
AssertionError: expected Error: spawnSync … ETIMEDOUT to be undefined   ← audit hung >60s on the wedged child
(also failing: triage signature, build-index --root, refresh-index --root, query-index unknown flag, runGold --bogus, parallel-agents --bogus, skill:audit record malformed JSON, build-index/refresh-index unreadable-file logging)
Test Files  1 failed (1) · Tests  12 failed | 5 passed (17) · Duration 123.62s
```

### Verification Output (post-fix, fresh run)

```text
$ yarn vitest run tests/audit/scriptsToolchain.test.js tests/scripts/benchSkeleton.test.js tests/scripts/decisionCoverage.test.js tests/scripts/parallelAgentsTimeout.test.js tests/scripts/verifyReleaseTimeout.test.js tests/cli/index.test.js tests/consistency/installedMirrorSync.test.js
 ✓ tests/audit/scriptsToolchain.test.js (17 tests)
 Test Files  7 passed (7)
      Tests  61 passed (61)
   Duration 4.35s
```

### Notes

- Out-of-scope observation for @planner (not fixed — `src/` is read-only here): `src/index/buildIndex.js` parse workers `catch { return null; }` silently skip unreadable files and `parsedCodeFileCount` counts *attempted* parses, so the summary cannot reveal a partial index. The scripts now pre-check readability over the discovery snapshot (one enumeration, reused by `buildCodeIndex`) and log each skipped file — satisfying "never silent partial index" at the CLI layer. A `skippedFiles` field in the build summary would be the cleaner src-level fix.
- `node_modules` in the worktree is a symlink to the main repo's (gitignored); needed to run vitest.
- Milestone commit: `milestone: TASK-010 scripts toolchain audit fixes + regression tests` on `handoff/task-010`.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/scriptsToolchain.test.js tests/scripts/benchSkeleton.test.js tests/scripts/decisionCoverage.test.js tests/scripts/parallelAgentsTimeout.test.js tests/scripts/verifyReleaseTimeout.test.js tests/cli/index.test.js tests/consistency/installedMirrorSync.test.js
  result: 61 pass / 0 fail (7 files, fresh run)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented; RED_OUTPUT contains real assertion failures (12 failed/5 passed pre-fix)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: scripts/index/build-index.mjs:14-17 — `unexpected` filter only rejects `--*` args; a stray positional (e.g. `build-index.mjs typo`) is silently ignored. refresh-index rejects all leftovers; build-index could match for consistency.
    - file: scripts/index/build-index.mjs:88-90 (same helper in query-index.mjs, refresh-index.mjs, triage.mjs) — `--root=` (empty `=` value) is accepted and falls back to cwd; a missing-value error would be more consistent with the bare-flag path.
    - file: scripts/bench/parallel-agents.mjs:125-131 — IIFE-wrapped try/catch around parseArgs is awkward but correct (fail() exits); cosmetic only.
    - file: docs/AI_HANDOFF/tasks/TASK-010.md — executor model unverified: host limitation left only devin/swe-2 available, so reviewer == executor model; human please confirm before merge.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Substantive review done — arg-parse fixes are uniform and correct (missing-value → exit 2/non-zero, unknown flag → error, `--` separator handling in triage is right); unreadable-file surfacing reuses the discovery snapshot (no extra enumeration); audit-perf spawnSync/execFileSync now carry timeout+SIGKILL and the wedged-hook test proves it. execFileSync timeout degrades to [] via existing catch — acceptable.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
