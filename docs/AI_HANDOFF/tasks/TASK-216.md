# TASK-216 — Archive-suggestion check (DOC-304)

- Status: `ready`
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
