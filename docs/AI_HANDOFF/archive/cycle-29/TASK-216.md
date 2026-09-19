# TASK-216 — Archive-suggestion check (DOC-304)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-007, §FR-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add an `archive-suggestions` check (severity `warning`) to `docContracts.js`: registered `canonical`/`owner` docs scoring ≥2 staleness signals (unreferenced via TASK-215's link index, over `budget.max_lines`, mtime older than 180 days vs injected `now`) get ranked as archive candidates. Advisory only — nothing is moved.

## Target Files

- `src/core/docContracts.js` — `archive-suggestions` check appended in `runDocContractChecks` (after `dead-docs`); `runDocContractChecks` gains optional `now` param (ms epoch or `Date`, default `Date.now()`); `ARCHIVE_STALE_DAYS = 180` constant.
- `tests/consistency/docContracts.test.js` — new describe block for `archive-suggestions` (tmpdir fixtures + `fs.utimesSync` for mtimes).

## Progress

(planner: executor appends milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | doc with unreferenced + over-budget + stale (3 signals) is suggested; detail names its signals | warning detail lists path + signal names | tmpdir: registry entry with budget 10, file 50 lines, old mtime, no inbound links |
| 2 | edge | doc with only 1 signal (e.g. stale only) | NOT suggested | fixture: stale mtime but linked + within budget |
| 3 | edge | injected `now` boundary — mtime exactly at 180d cut-off; and `now` omitted → `Date.now()` used | deterministic result at boundary; live run doesn't throw | `fs.utimesSync` mtime = now − 180d ±1s |
| 4 | edge | entry `class: archive`/`derived`/`runtime`/`generated` never suggested (scope = canonical/owner only) | excluded from detail | fixture with stale+over-budget archive-class entry |
| 5 | unit | ranking + truncation: >10 candidates sorted by signal count desc | top-10 detail, `(+N more)` suffix | fixture with 12 candidates of varying signal counts |

## Test Files

- `tests/consistency/docContracts.test.js` — extends existing file.

## Verification Commands

```bash
yarn test tests/consistency/docContracts.test.js
node bin/ukit doctor --docs   # smoke: archive-suggestions line appears, warning severity
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Warning severity only; exit/behavior of `doctor --docs` unchanged for warnings.
- [ ] Reuses `computeInboundLinkIndex`/`collectScannableDocs` from TASK-215 — no duplicate link scanner.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-215 phải done trước (same files, sequential wave 1; consumes its exported helpers).

## Interfaces

- Consumes: `collectScannableDocs(rootDir, registry) → Promise<string[]>`, `computeInboundLinkIndex(rootDir, mdFiles) → Promise<Map<relPath, Set<referrerRelPath>>>` (from TASK-215); `runDocContractChecks({ rootDir, scope })` existing signature.
- Produces: `runDocContractChecks({ rootDir, scope?, now? })` — `now` optional (ms epoch | `Date`); report `checks` gains id `archive-suggestions`. No other consumer this cycle.

---

## Discussion

(chưa có comment)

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

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT: `Test Files 1 failed (1) / Tests 8 failed | 16 passed (24)` — all 6 new `archive-suggestions` cases failed with `TypeError: Cannot read properties of undefined (reading 'passed')` (check id absent) plus the id-list contract test.

### What changed

- `src/core/docContracts.js` — added exported `ARCHIVE_STALE_DAYS = 180`; `runDocContractChecks` gains optional `now` (ms epoch | `Date`, default `Date.now()`); new `checkArchiveSuggestions` appended after `dead-docs` (and to the no-registry skip list). Scoring per FR-007: file entries with `class ∈ {canonical, owner}` get signals `unreferenced` (zero inbound via TASK-215's `computeInboundLinkIndex` over `collectScannableDocs` — no duplicate scanner), `over-budget` (lines > `budget.max_lines` when declared), `stale` (`mtimeMs < now − 180d`); ≥2 signals → candidate, ranked by signal count desc, top-10 detail with `(+N more)`, signals named per doc. Severity `warning`, always `passed: true` (advisory — nothing moved).
- `tests/consistency/docContracts.test.js` — check-id contract updated to 9 ids; new describe block `archive-suggestions` with 5 cases (3-signal suggestion + named signals; 1-signal rejection; injected-`now` 180d boundary ±1s + omitted-`now` live run; archive/derived/runtime/generated exclusion; 12-candidate ranking + `(+2 more)` truncation) using tmpdir + `fs.utimesSync`.
- `docs/AI_HANDOFF/INDEX.md` — TASK-216 row → `pending_review`.

### Verification output (fresh run)

- `vitest run tests/consistency/docContracts.test.js` → `Tests 1 failed | 23 passed (24)`. All 6 new archive-suggestions tests PASS. The 1 failure is `happy path on the real repo → zero errors`: pre-existing on base commit (verified via `git stash` — base also fails 1/18) because the worktree lacks untracked runtime files (`CLAUDE.md`, `AGENTS.md`, `docs/WORKLOG_ARCHIVE.md`, `.codex/`, `.omp/`, `.ukit/`). Not a regression from this change.
- `node bin/ukit doctor --docs` → prints `✓ registered canonical/owner docs scored for archive candidacy (advisory) (warning)`; exit code 0; the only `✗` is the same pre-existing registry disk-check noise from absent untracked files.

## Reviewer Verdict

- REVIEWER_MODEL: claude-opus-4 — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 285cbb6

### Verification (fresh re-runs on main)

- `yarn test tests/consistency/docContracts.test.js` → 24/24 PASS, including all 6 new `archive-suggestions` cases (3-signal suggestion + named signals; 1-signal rejection; injected-`now` 180d boundary; archive/derived/runtime/generated class exclusion; 12-candidate ranking + `(+2 more)` truncation).
- `node bin/ukit doctor --docs` → `archive-suggestions` advisory line present, `passed`, severity warning; doc-contract summary `9 passed, 0 errors`; doctor exit-1 is the pre-existing `ACTIVE.md` runtime-file check (verified on base 91b0ecc), unrelated.
- Reuse contract verified: `checkArchiveSuggestions` consumes TASK-215's `collectScannableDocs`/`computeInboundLinkIndex` — no duplicate scanner.

### Findings

- FR-007 conformant: file entries with `class ∈ {canonical, owner}` scored on `unreferenced` (zero inbound via shared index), `over-budget` (lines > `budget.max_lines` when declared), `stale` (`mtimeMs < now − 180d`); ≥2 signals → candidate; ranked by signal count desc; top-10 + `(+N more)`; signals named per doc.
- FR-008 conformant: `runDocContractChecks({rootDir, scope, now?})` — `now` accepts ms epoch or `Date`, defaults to `Date.now()`; absent-`now` behavior unchanged; `ARCHIVE_STALE_DAYS = 180` exported constant.
- Check ordering correct: appended after `dead-docs`, before `templates`; also added to the no-registry skipped list.
- Minor (non-blocking): line counting uses `content.split('\n').length` (trailing newline counts +1 vs `wc -l`) — same convention as the existing `budgets` check, so consistent.
- Minor (non-blocking): re-scans docs/rebuilds the inbound index after `dead-docs` already did — sequential advisory cost only; no correctness issue.
- No new deps; no unrelated changes.
