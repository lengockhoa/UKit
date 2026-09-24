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

(planner note: append milestone entries per template contract)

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
