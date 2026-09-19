# TASK-215 — Dead-doc detection check (DOC-303)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-005, §FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add a `dead-docs` check (severity `warning`) to `src/core/docContracts.js`: `.md` files under docs scope that are not registry entries, not `source_of_truth` targets, and have zero inbound markdown links get flagged as orphans. Export the link-index helpers so TASK-216 reuses them.

## Target Files

- `src/core/docContracts.js` — new `dead-docs` check wired into `runDocContractChecks` (after `budgets`, before `templates`); exported helpers `collectScannableDocs(rootDir, registry)` and `computeInboundLinkIndex(rootDir, mdFiles)`; exclusion list per SPEC §FR-006.
- `tests/consistency/docContracts.test.js` — new describe block for `dead-docs` on tmpdir fixtures.

## Progress

(planner: executor appends milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | registered + inbound-linked docs pass; unregistered unlinked doc flagged | `dead-docs` warning names `docs/ORPHAN.md`; linked doc absent from detail | tmpdir: registry entry `docs/A.md` linking `docs/B.md`; orphan `docs/ORPHAN.md` |
| 2 | edge | empty scope — no `.md` files at all beyond registry | check `passed: true` (not skipped, not error) | tmpdir with registry + one registered file only |
| 3 | edge | doc referenced only as `source_of_truth` of another entry, or inside a dir-type `entry.path` (`docs/x/`) | not flagged | fixture: dir entry covering the file; `source_of_truth` pointing at unlinked file |
| 4 | edge | exclusions honored: `CHANGELOG.md`, `README.md`, `docs/AI_HANDOFF/archive/cycle-1/X.md` unlinked | never flagged | fixture planting excluded unlinked files |
| 5 | unit | >10 dead docs → detail truncates with `(+N more)` | detail lists 10 + count suffix | fixture with 12 orphans |

## Test Files

- `tests/consistency/docContracts.test.js` — extends existing file (reuse `makeTmpDir`/`writeRegistry` helpers).

## Verification Commands

```bash
yarn test tests/consistency/docContracts.test.js
node bin/ukit doctor --docs   # smoke: dead-docs line appears, warning severity
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Check never throws; warning severity only — `summary.errors` unchanged by dead-docs findings.
- [ ] `collectScannableDocs` + `computeInboundLinkIndex` exported for TASK-216.
- [ ] Không regression ở suite liên quan (`yarn test tests/consistency/`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — but must land before TASK-216 (same files, sequential wave 1).

## Interfaces

- Consumes: existing internals of `docContracts.js` (`walkFiles`, `readText`, `canonicalMdFiles`, `makeCheck`, `MD_LINK_RE`).
- Produces (consumed by TASK-216): `collectScannableDocs(rootDir, registry) → Promise<string[]>` (repo-relative `.md` paths in dead-doc scope); `computeInboundLinkIndex(rootDir, mdFiles) → Promise<Map<relPath, Set<referrerRelPath>>>`; check id `dead-docs` in report.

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
- EXECUTOR_SUBAGENT: (none — direct execution)
- RED_OUTPUT: `9 failed | 9 passed` — `TypeError: collectScannableDocs is not a function`; `TypeError: Cannot read properties of undefined (reading 'passed')` (dead-docs check absent); report-contract id list missing `dead-docs`.

### Work done

- Added `dead-docs` check (severity `warning`, advisory `passed:true` + detail) to `src/core/docContracts.js`, wired into `runDocContractChecks` after `budgets`, before `templates`; also added to the no-registry skipped list.
- Exported `collectScannableDocs(rootDir, registry) → Promise<string[]>` (root `*.md` + `docs/**` + registered dir entries, minus exclusions) and `computeInboundLinkIndex(rootDir, mdFiles) → Promise<Map<relPath, Set<referrer>>>` for TASK-216.
- Exclusions per FR-006: `CHANGELOG.md`, `README.md`, any `archive/` segment, `node_modules`, dot-dirs/dot-files.
- Dead = not a registry `entry.path` (file or inside dir entry), not any `source_of_truth` target, zero inbound links. Detail lists ≤10 + `(+N more)`.
- Tests: new describe block `docContracts — dead-docs check (DOC-303 / FR-005..006)` — 7 tests covering all 5 required cases + live-repo orphan-free + helper exports; updated report-contract id list to 8 checks.

### Verification output

- `vitest run tests/consistency/docContracts.test.js` → `1 failed | 17 passed (18)`. The single failure (`happy path on the real repo` → registry check) is pre-existing: baseline `git stash` run failed identically (10/11) — worktree lacks gitignored generated files (CLAUDE.md, AGENTS.md, .omp/, .codex/, .ukit/, docs/WORKLOG_ARCHIVE.md). No regression introduced.
- `node bin/ukit doctor --docs` → dead-docs line present: `✓ docs in scope are registered, referenced, or inbound-linked (orphans advisory) (warning)`; registry error is the same pre-existing worktree artifact.
- `vitest run tests/consistency/` → failing-file list identical before/after change (verified via stash diff: `IDENTICAL FAILURES — no regression`).

### Files changed

- `src/core/docContracts.js`
- `tests/consistency/docContracts.test.js`

### Deviations

- None vs spec. Note: dead-doc warnings are reported via `passed:true` + `severity:'warning'` + `detail` (same advisory pattern as `budgets` warnings), so `summary.errors` is untouched; a check-level `passed:false` warning would break the existing happy-path contract.

## Reviewer Verdict

- REVIEWER_MODEL: claude-opus-4 — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 285cbb6

### Verification (fresh re-runs on main)

- `yarn test tests/consistency/docContracts.test.js` → 24/24 PASS on main (executor's 1 worktree failure was an env artifact of missing gitignored runtime files, as reported).
- `node bin/ukit doctor --docs` → `dead-docs` advisory line present: `docs in scope are registered, referenced, or inbound-linked (orphans advisory) (warning)`; doc-contract summary `9 passed, 0 errors`. The separate `✗ docs/AI_HANDOFF/` runtime-file failure (`ACTIVE.md` absent) confirmed pre-existing on base commit 91b0ecc — unrelated to this change.
- `collectScannableDocs` + `computeInboundLinkIndex` exports verified in source (TASK-216 contract met).

### Findings

- FR-005 conformant: scope = root `*.md` + `docs/**` + registered dir entries; dead = not registry entry.path (file or inside dir entry), not any `source_of_truth` target, zero inbound links; ≤10 detail + `(+N more)`; `passed:true` + `severity:'warning'` — never an error, `summary.errors` untouched (correct advisory pattern).
- FR-006 conformant: `CHANGELOG.md`/`README.md` basenames, `archive/` segment, `node_modules`, dot-dirs/dot-files excluded.
- Link index resolves referrer-relative then repo-root-relative — matches docs linking conventions; self-links excluded; external/anchor links skipped.
- Minor (non-blocking): `source_of_truth` pointing to a dir without trailing `/` won't cover contained files — registry convention uses trailing `/`, and live registry is consistent.
- Minor (non-blocking): `walkFiles` per-dir is sequential and the link index is rebuilt again in `archive-suggestions` — O(files) re-scan, acceptable for advisory checks.
- No new deps; no unrelated changes.
