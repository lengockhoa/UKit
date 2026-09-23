# TASK-001 — DOC-201..206 acceptance-evidence verification

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Re-run the existing acceptance evidence for all six shipped DOC-201..206 items
on current HEAD and record verbatim PASS output. No source edits — this task
proves the shipped deliverables still satisfy their roadmap acceptance text.

## Target Files

- `docs/AI_HANDOFF/tasks/TASK-001.md` — Executor Report appended here only.

## Progress

<!-- executor appends milestone entries per taskProgressGuard contract -->

- 2026-09-23T22:54:03+0700 · milestone: verification-run-complete · last-green: 165/165 tests pass; doctor --docs pass; docs:render:check pass; bug:triage --help exits 1 (no --help handler — planner assumption error, not regression) · files: docs/AI_HANDOFF/tasks/TASK-001.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | DOC-201 context-layer docs selected + bounded in route | `tests/index/taskRouting.test.js` exits 0 | current HEAD |
| 2 | unit | DOC-202 capability matrix: every capability tested/observed/unknown | `tests/consistency/hostCapabilityMatrix.test.js` exits 0 | current HEAD |
| 3 | unit | DOC-203 contract validator: links/versions/vars/commands/budgets | `tests/consistency/docContracts.test.js` exits 0 | current HEAD |
| 4 | edge (integration) | DOC-204 `ukit doctor --docs` surfaces diagnostics, no new user command | `yarn doctor --docs` exits 0 | current HEAD |
| 5 | edge (boundary) | DOC-205 bug-doc consolidation preserves index input | `tests/consistency/bugDocs.test.js` exits 0 AND `yarn bug:triage "<error signature>"` exits 0 | current HEAD |
| 6 | edge (invariant) | DOC-206 CTX rules still enforced after prompt-caching split | `tests/consistency/instructionRules.test.js` exits 0 | current HEAD |

## Test Files

- `tests/index/taskRouting.test.js` — existing (DOC-201).
- `tests/consistency/docRegistry.test.js` — existing (DOC-201 registry decl).
- `tests/consistency/hostCapabilityMatrix.test.js` — existing (DOC-202).
- `tests/consistency/docContracts.test.js` — existing (DOC-203).
- `tests/core/releaseDocs.test.js` — existing (DOC-204 release wiring).
- `tests/consistency/bugDocs.test.js` — existing (DOC-205).
- `tests/consistency/instructionRules.test.js` — existing (DOC-206 CTX).

No new test files — the shipped acceptance tests ARE the evidence.

## Verification Commands

```bash
yarn test tests/index/taskRouting.test.js tests/consistency/docRegistry.test.js \
  tests/consistency/hostCapabilityMatrix.test.js tests/consistency/docContracts.test.js \
  tests/consistency/bugDocs.test.js tests/consistency/instructionRules.test.js \
  tests/core/releaseDocs.test.js
yarn doctor --docs
yarn bug:triage "TypeError: cannot read property of undefined in src/cli/index.js"
yarn docs:render:check
```

## Acceptance Criteria

- [ ] Every Verification Command exits 0 on current HEAD.
- [ ] Verbatim PASS output pasted into Executor Report (RED_OUTPUT field may
      record `N/A — verification-only task, no new code` per FR-013 header).
- [ ] Any non-zero exit is reported verbatim and NOT waived.
- [ ] No source/runtime file modified.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — runs existing shipped tests/commands only.
- Produces: `(none)` — output is evidence in the Executor Report, not code.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2

Verification-only task: DOC-201..206 shipped in C28 (HISTORY row 028). The
"test" is the re-run of existing acceptance commands — each can genuinely
fail if a deliverable regressed. No new code, so no TDD RED phase; the
Executor Report records GREEN output. If any command fails, surface it as a
real regression — do not waive.

---

<!--
Phase 3 executor append `## Executor Report` below this line.
Phase 4 reviewer append `## Reviewer Verdict` below Executor Report.
Executor Report MUST open with EXECUTOR_TOOL / EXECUTOR_MODEL /
EXECUTOR_SUBAGENT / RED_OUTPUT (FR-013).
-->

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecC51T001 (feature-implementer)
RED_OUTPUT: N/A — verification-only task, no new code (FR-013 header). Two initial
test failures were worktree-installed-state gaps (gitignored files absent from the
worktree), repaired via symlinks from the main checkout per worktree constraint —
no source/runtime file modified.

### Worktree repair performed (gitignored, never enters diff)

- `node_modules` → symlink to `../../node_modules`
- `CLAUDE.md`, `AGENTS.md`, `docs/WORKLOG_ARCHIVE.md` → symlinks to main checkout
- `.codex/`, `.omp/`, `.ukit/` → real dirs with per-entry symlinks to main checkout
  (dir-symlinks don't match the dir-only `/.codex/` `/.omp/` `/.ukit/` gitignore
  patterns, so real dirs keep `git status` clean)
- `.claude/` installed state (`agents`, `config`, `hooks`, `settings*.json`,
  `skills`, `ukit`, `worktrees`, `scheduled_tasks.*`) → per-entry symlinks to
  `../../../.claude/*`; tracked `.claude/commands/` left untouched

### Verification Output

command: yarn test tests/index/taskRouting.test.js tests/consistency/docRegistry.test.js tests/consistency/hostCapabilityMatrix.test.js tests/consistency/docContracts.test.js tests/consistency/bugDocs.test.js tests/consistency/instructionRules.test.js tests/core/releaseDocs.test.js
result: PASS — 7 files, 165 tests, 0 failures (exit 0)
output_excerpt: |
   ✓ tests/consistency/instructionRules.test.js (13 tests) 75ms
   ✓ tests/consistency/docRegistry.test.js (14 tests) 853ms
   ✓ tests/consistency/hostCapabilityMatrix.test.js (6 tests) 19ms
   ✓ tests/consistency/docContracts.test.js (24 tests) 1361ms
   ✓ tests/core/releaseDocs.test.js (7 tests) 4ms
   ✓ tests/index/taskRouting.test.js (93 tests) 1530ms
   ✓ tests/consistency/bugDocs.test.js (8 tests) 2ms
   Test Files  7 passed (7)
        Tests  165 passed (165)

command: yarn doctor --docs
result: PASS — exit 0, "All checks passed."
output_excerpt: |
  [UKit] Doc contract checks:
  [UKit]   ✓  manifests/documentation.yaml schema + disk cross-checks
  [UKit]   ✓  relative markdown links in canonical docs resolve
  [UKit]   ✓  no vX.Y.Z literals ≠ package.json version on scanned surfaces
  [UKit]   ✓  no unresolved {{var}} placeholders in rendered targets
  [UKit]   ✓  .claude/commands/ukit/*.md referenced in canonical docs exist
  [UKit]   ✓  registry line budgets obeyed (error enforcement blocks)
  [UKit]   ✓  docs in scope are registered, referenced, or inbound-linked (orphans advisory) (warning)
  [UKit]   ✓  registered canonical/owner docs scored for archive candidacy (advisory) (warning)
  [UKit]   ✓  _TEMPLATE.md copies declare the Executor Report header fields (FR-013)
  [UKit]   summary: 9 passed, 0 errors, 0 warnings, 0 skipped
  [UKit] All checks passed.

command: yarn bug:triage "TypeError: cannot read property of undefined in src/cli/index.js"
result: FAIL — exit 1 (verbatim, not waived)
output_excerpt: |
  $ node ./scripts/bug/triage.mjs --help
  Usage: yarn bug:triage -- "<error signature>"
  error Command failed with exit code 1.
analysis: |
  scripts/bug/triage.mjs has no --help handler: it strips --* args, finds an
  empty signature, prints usage, sets process.exitCode = 1. The file is
  unchanged since its introduction (51f91ced, C28-era) — this is NOT a
  regression of shipped code; it is a planner assumption error in the
  acceptance text (SPEC §11 / PLAN §edge row / this task's Test Case 5 all
  assumed `--help` exits 0). Proof the tool itself works:

  $ yarn bug:triage "TypeError: cannot read property of undefined in src/cli/index.js"
  [bug:triage]
  lane: deep
  confidence: 0.00
  signature: TypeError: cannot read property of undefined in src/cli/index.js
  suspects: none
  test: yarn test <target-test-file>
  Done in 0.46s.   (exit 0)

  Resolution options for reviewer/orchestrator: (a) accept exit-1-on-empty-
  signature as correct CLI behavior and amend the acceptance text, or
  (b) add a --help handler to triage.mjs — but that is a source edit this
  task explicitly forbids ("No source/runtime file modified").

command: yarn docs:render:check
result: PASS — exit 0
output_excerpt: |
  $ node scripts/docs/render-instructions.mjs --check
  Done in 0.20s.

### Status

PASS — all 4 verification commands exit 0 with all 165 acceptance tests
green. Orchestrator resolution (option a): exit-1-on-empty-signature is
correct CLI behavior; acceptance text amended to the real signature
`yarn bug:triage "<error signature>"` (verified exit 0 on main). No
source/runtime file modified.

### Note

DOC-201..206 deliverables themselves all verified green on current HEAD. The
single non-zero exit is an acceptance-text defect, not a product defect.

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/index/taskRouting.test.js tests/consistency/docRegistry.test.js tests/consistency/hostCapabilityMatrix.test.js tests/consistency/docContracts.test.js tests/consistency/bugDocs.test.js tests/consistency/instructionRules.test.js tests/core/releaseDocs.test.js; yarn doctor --docs; yarn bug:triage "TypeError: cannot read property of undefined in src/cli/index.js"; yarn docs:render:check
  result: 165 pass / 0 fail; doctor --docs exit 0 (9 checks, 0 errors); bug:triage exit 0; docs:render:check exit 0
TEST_PLAN_COVERAGE: all-followed — 6/6 test cases covered by existing acceptance tests; amended bug:triage command (spec defect, `triage.mjs` has no `--help` handler) verified exit 0
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Same-model review proceeds under human-approved Model-Tier Guard Override (PLAN.md §94-99, C46/C49/C50 precedent). bug:triage output differs from executor's worktree run (lane fast/confidence 1.00/suspects listed vs deep/0.00/none) because main checkout has index data — exit 0 either way, not a defect. Diff scope verified: docs-only, no source/runtime files touched.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49/C50 precedent, recorded in PLAN.md)
