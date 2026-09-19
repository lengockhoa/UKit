# TASK-210 — Doctor/release integration for doc checks (DOC-204)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-007, FR-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire the DOC-203 validator into `ukit doctor --docs` (advisory for warnings, exit-code-blocking for errors) and into `scripts/release/verify-release.mjs` as a `Doc contracts` step; document in RELEASE_CHECKLIST.

## Target Files

- `src/cli/commands/doctor.js` — add `--docs` to KNOWN_FLAGS + help text; when set and `<projectRoot>/manifests/documentation.yaml` exists, run `runDocContractChecks` and print `[UKit] Doc contract checks:` block; errors → `process.exitCode = 1`; warnings → advisory lines only
- `tests/cli/doctorCommand.test.js` — new cases
- `scripts/release/verify-release.mjs` — add step `{ label:'Doc contracts', command:'yarn', args:['vitest','run','tests/consistency/docContracts.test.js'] }` before the full-suite step
- `docs/RELEASE_CHECKLIST.md` — one line noting `release:verify` now includes doc-contract validation

## Progress

<!-- append milestone entries per handoff.milestoneIntervalMin -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `runDoctor` with `--docs` on a fixture repo with valid manifest + docs | doc-contract block printed; no exitCode failure | tmp projectRoot with manifests/documentation.yaml + docs |
| 2 | edge (downstream) | `--docs` where projectRoot has no `manifests/documentation.yaml` | prints skip advisory, exitCode untouched | tmp projectRoot minimal |
| 3 | edge (violation) | fixture with a broken doc link / over-budget error file | `process.exitCode === 1`; remedy line printed | tmp fixture |
| 4 | edge (flag) | `ukit doctor --bogus` still rejected | `Unknown option` error unchanged | existing KNOWN_FLAGS path |

## Test Files

- `tests/cli/doctorCommand.test.js`

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/cli/doctorCommand.test.js tests/consistency/docContracts.test.js
node bin/ukit doctor --docs
```

## Acceptance Criteria

- [ ] `ukit doctor --docs` prints a per-check report in the maintainer repo and exits non-zero only on `error` severity.
- [ ] Downstream projects (no doc manifest) get a skip advisory — never a failure.
- [ ] `yarn release:verify` runs the Doc contracts step (visible in step list).
- [ ] All §Test Cases PASS; no regression in `tests/cli/`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-209 (done first — wave 0) — consumes `runDocContractChecks`.

## Interfaces

- Consumes: `runDocContractChecks({ rootDir, scope }) → { checks: CheckResult[], summary }` from `src/core/docContracts.js` (TASK-209; SPEC §8).
- Produces: `ukit doctor --docs` CLI surface; verify-release step label `Doc contracts` (string — release tooling/tests may grep it).

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- Date: 2026-09-19

### RED_OUTPUT (before implementation)

```
FAIL tests/cli/doctorCommand.test.js > runDoctor > --docs doc-contract checks (4 failed / 25 passed)
AssertionError: expected [Function] to throw error including 'Unknown option: --bogus' but got
'Unknown option: --docs. Supported: --help, -h, --skills, --gateway'
```

All 4 new cases failed because `--docs` was not yet a known flag — expected RED.

### Files changed

- `src/cli/commands/doctor.js` — `--docs` added to KNOWN_FLAGS/help; new `[UKit] Doc contract checks:` block gated on `manifests/documentation.yaml` existence; skip advisory "not a doc-governed project — skipped"; per-check `✓/✗/-` lines with detail + remedy; summary line; error-severity failures feed the existing `process.exitCode = 1` tail.
- `tests/cli/doctorCommand.test.js` — new `--docs doc-contract checks` describe with 4 cases (happy/skip/error/flag).
- `scripts/release/verify-release.mjs` — `Doc contracts` step (`yarn vitest run tests/consistency/docContracts.test.js`) inserted before `Core test suite`.
- `docs/RELEASE_CHECKLIST.md` — one-line mention of the doc-contract step in the `release:verify` description.

### Verification output (fresh runs, cwd = worktree)

```
vitest run tests/cli/doctorCommand.test.js tests/consistency/docContracts.test.js
  ✓ tests/consistency/docContracts.test.js (9 tests)
  ✓ tests/cli/doctorCommand.test.js (29 tests)
  Test Files 2 passed (2) | Tests 38 passed (38)

node bin/ukit doctor --docs   (exit=1 — pre-existing non-doc failures only)
[UKit] Doc contract checks:
[UKit]   ✓  manifests/documentation.yaml schema + disk cross-checks
[UKit]   ✓  relative markdown links in canonical docs resolve
[UKit]   ✓  no vX.Y.Z literals ≠ package.json version on scanned surfaces
[UKit]   ✓  no unresolved {{var}} placeholders in rendered targets
[UKit]   ✓  .claude/commands/ukit/*.md referenced in canonical docs exist
[UKit]   ✓  registry line budgets obeyed (error enforcement blocks) (warning)
[UKit]      detail: templates/instructions/core.md: 211 lines > max_lines 160
[UKit]   ✓  _TEMPLATE.md copies declare the Executor Report header fields (FR-013)
[UKit]   summary: 7 passed, 0 errors, 0 warnings, 0 skipped
```

### Deviations / notes

- **Worktree env seeding (untracked artifacts):** the worktree lacked gitignored files that the real-repo `docContracts` test requires (`CLAUDE.md`, `AGENTS.md`, `docs/WORKLOG_ARCHIVE.md`, `.codex/README.md`, `.omp/`, `.ukit/README.md`). Fixed by `yarn docs:render` (regenerates CLAUDE/AGENTS + mirrors) plus minimal seeding of the missing runtime artifacts. Nothing committed.
- `doctor --docs` exit=1 in the worktree comes from pre-existing install-state checks (`project-important` wiring, `docs/AI_HANDOFF`), not the doc-contract block — block reports `0 errors`. A warning-severity check prints `(warning)` and is advisory-only per spec.
- Skip-advisory wording uses `—` separator before "skipped" so it does not collide with the `Doc contract checks:` block header.

## Reviewer Verdict

- REVIEWER_MODEL: kimi-k2.5 (Moonshot AI) — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 879dc94

### Verification (fresh re-runs on main)

- `vitest run tests/cli/doctorCommand.test.js tests/consistency/docContracts.test.js` → 38/38 PASS (4 new --docs cases present).
- `node bin/ukit doctor --docs` (live, maintainer repo) → `[UKit] Doc contract checks:` block, 7 per-check `✓` lines, `summary: 7 passed, 0 errors, 0 warnings, 0 skipped`; warning check prints `(warning)` + remedy, advisory only.
- `scripts/release/verify-release.mjs` line 49: `label: 'Doc contracts'` step present before core suite; `docs/RELEASE_CHECKLIST.md` mentions the step (FR-008 ✓).
- Manifest-absent branch prints skip advisory without touching exitCode (verified in code: `docContractErrors` only set inside the manifest-exists branch; test case 2 green).

### Findings

- `--docs` correctly added to KNOWN_FLAGS + help; `--bogus` rejection unchanged.
- Error path feeds the existing `process.exitCode = 1` tail — no bespoke exit handling. Correct per FR-007.
- Worktree env-seeding deviations are untracked/gitignored artifacts — nothing committed; confirmed `git status` clean on main.
- Minor note (non-blocking): warning check prints `✓ … (warning)` — `passed:true` by design per SPEC §14 advisory semantics; summary counts it as passed, not warning, in `summary.warnings`. Acceptable; consistent with docContracts contract.
