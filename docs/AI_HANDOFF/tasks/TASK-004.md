# TASK-004 — Audit: core handoff/contracts/compact/experiments

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (b,e,f), FR-003; §6 row TASK-004
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the handoff/contracts machinery — `docContracts`, `handoffDocValidator`,
`taskBudgetValidator`, `taskProgressGuard`, `executionContracts`,
`reviewPanelAggregate`, `src/core/compact/{index,threshold,contextBudget}.js`,
`src/core/experiments/{deliberation,dynamicWorkflow}.js` (11 files) — for validator
false-accepts/false-rejects, contract drift between `src/` and shipped `.mjs` twins,
budget math errors, and dead experiment code; fix real defects with regression tests.

## Target Files

- `src/core/{docContracts,handoffDocValidator,taskBudgetValidator,taskProgressGuard,executionContracts,reviewPanelAggregate}.js`, `src/core/compact/*.js`, `src/core/experiments/*.js` — audit scope; edit only files with confirmed defects

## Progress

- 2026-09-24T09:14:00+07:00 · milestone: audit-fixes-green · last-green: 158/158 tests pass across the 8 verification files · files: src/core/handoffDocValidator.js, src/core/taskBudgetValidator.js, src/core/taskProgressGuard.js, src/core/docContracts.js, src/core/compact/contextBudget.js, src/core/compact/index.js, src/core/experiments/deliberation.js, src/core/experiments/dynamicWorkflow.js, template_project/.claude/ukit/index/handoff-doc-validator.mjs, template_project/.claude/ukit/index/task-budget-validator.mjs, tests/audit/handoffContracts.test.js · drift: tests/audit/handoffContracts.test.js is the new test file named in §Test Files; shipped .mjs twins are the declared parity targets of the audit scope

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `handoffDocValidator` accepts a well-formed plan (§1–§6 + Planner Report) and rejects a plan missing `## §4` | ok=true for valid; failure names `## §4` for invalid | valid + §4-less plan markdown |
| 2 | edge (boundary) | `taskBudgetValidator` verdict flips exactly at thresholds (3 target files ok / 4 needs_breakdown; ≤10 verification-min ok) | boundary values produce documented verdicts | synthetic task files at boundary |
| 3 | edge (malformed input) | `taskProgressGuard` on a task file with malformed progress timestamp → `malformed-entry` violation, not a crash/NaN pass | violation type `malformed-entry` reported | progress entry with `ts=not-a-date` |
| 4 | edge (drift) | shipped twins `template_project/.claude/ukit/index/{handoff-doc-validator,task-budget-validator}.mjs` behave identically to `src/` versions on the same input | same verdict/failures for identical markdown | run both on fixture corpus |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/handoffContracts.test.js` — new file for cases 1–5.
- Existing coverage: `tests/core/{handoffDocValidator,taskBudgetValidator,taskProgressGuard}.test.js`, `tests/consistency/{docContracts,executionContractSync,reviewPanelContract}.test.js`, `tests/hooks/compactThresholdHook.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/handoffContracts.test.js tests/core/handoffDocValidator.test.js tests/core/taskBudgetValidator.test.js tests/core/taskProgressGuard.test.js tests/consistency/docContracts.test.js tests/consistency/executionContractSync.test.js tests/consistency/reviewPanelContract.test.js tests/hooks/compactThresholdHook.test.js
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

- Consumes: `(none)`
- Produces: `validateHandoffDoc(markdown, kind)`, `validateTaskFile(markdown, criteria)`, `DEFAULT_CRITERIA`, `VERIFICATION_MINUTE_TABLE`, `estimateVerificationMinutes` — mirrored byte-for-byte in shipped `.mjs` twins; any signature change must sync the twin (drift = defect).

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
These validators gate the whole handoff pipeline — a false-accept here ships bad state
files silently. The `src/`↔`.mjs` twin parity is explicitly maintained by convention
(see comment in `handoffDocValidator.js`); verify parity holds today and after any fix.
`compact/` enforces `autoCompactWindow < hardCapTokens` invariant (RULES.md).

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
- EXECUTOR_SUBAGENT: omp:Exec004 (feature-implementer)
- RED_OUTPUT: |
    × D1 — plan §-token prefix collision > missing §1 is not masked by a §10/§12 heading
    × D2 — taskProgressGuard expands brace/glob target-file patterns (2 tests)
    × D3 — taskProgressGuard reports malformed entries instead of dropping them
    × D4 — docContracts line count ignores trailing newline
    × D5 — taskBudgetValidator counts headerless test-case tables fully
    × D6 — contextBudget rejects non-positive/non-integer shipped caps
    × D7 — compactContextBlock never drops forced anchor lines
    × D8 — appendCompactHistory serializes concurrent appends
    × D9 — runArena deep-freezes candidates
    × D10 — runProgram budget.remaining counts unfinished tasks, not attempts
    Test Files  1 failed (1) · Tests  11 failed | 21 passed (32)

### SUMMARY

Audited all 11 in-scope files plus the 3 shipped `.mjs` twins. Found and fixed 10 real
defects (D1–D10 below); each has a RED→GREEN regression test in
`tests/audit/handoffContracts.test.js`. Twin parity re-verified after every fix
(src and `.mjs` edited identically; corpus parity test in §Test Case 4).

### PER-FILE FINDINGS

| File | Finding |
|------|---------|
| `src/core/handoffDocValidator.js` | **D1 fixed**: `planSectionPositions` used `startsWith('§1')` → `## §10`/`## §12` headings satisfied `§1` (false-accept of a plan missing §1, and corrupted the order check). Now requires a non-digit boundary. Twin `handoff-doc-validator.mjs` patched identically. |
| `src/core/taskBudgetValidator.js` | **D5 fixed**: `countTestCases` skipped the first pipe row unconditionally → a headerless table undercounted by 1 (false-ok at the boundary). Now skips header only when a separator row exists, or when the first row is the canonical `| # |` header. Twin `task-budget-validator.mjs` patched identically. |
| `src/core/taskProgressGuard.js` | **D2 fixed**: `collectTargetFiles` did literal Set membership only → brace (`src/core/{a,b}.js`) and glob (`src/core/compact/*.js`) target entries produced false `undeclared-drift` on every milestone (this task's own Target Files line uses both forms). Now expands braces + `*`/`**` globs. **D3 fixed**: a `- ` bullet containing `milestone:` that fails the entry grammar was silently dropped; now reported as `malformed-entry`. |
| `src/core/docContracts.js` | **D4 fixed**: `content.split('\n').length` counts a phantom line for trailing-newline files → a file at exactly `budget.max_lines` was flagged over-budget (error check + archive-suggestion signal). New `countLines` helper used in `checkBudgets` and `checkArchiveSuggestions`. |
| `src/core/compact/contextBudget.js` | **D6 fixed**: `loadShippedCompactBudget` accepted non-positive/non-integer `hardCapTokens` (0/-1/1.5) → `autoCompactWindow` collapsed to ≤0 or ≥ cap, breaking the `autoCompactWindow < hardCapTokens` invariant the hard-cap gate relies on. Extracted pure `deriveCompactBudget` with the same positive-integer contract as `positiveInteger()` in threshold.js. |
| `src/core/compact/index.js` | **D7 fixed**: `buildCompactedContextLines` broke on `maxLines` even for forced lines → in `forced-anchors` mode anchors beyond `maxLines` were silently dropped while `anchorCount` still reported them. Forced lines now bypass the line cap. **D8 fixed**: `appendCompactHistory` had the same unlocked read-modify-write race the file's own comment documents for compact-pressure.json → concurrent appends lost entries. Now under `withFileLock`. |
| `src/core/compact/threshold.js` | clean — capacity negotiation, release thresholds, session-scoped pressure doc, cooldowns all verified correct. |
| `src/core/executionContracts.js` | clean — tier ladder, escalation, config stripping verified. |
| `src/core/reviewPanelAggregate.js` | clean — verdict vocabulary matches `code-reviewer.md` canonical block (`APPROVED-WITH-MINOR`/`CRITICAL`); consensus math verified. |
| `src/core/experiments/deliberation.js` | **D9 fixed**: `runArena` used shallow `Object.freeze({...c})` → a judge could mutate nested `violations`/`evidence` arrays and hide hard-constraint violations from `verdictViolations` (false-accept). Now deep-freezes via `deepFreezeCopy`. |
| `src/core/experiments/dynamicWorkflow.js` | **D10 fixed**: `state.budget.remaining` initialized to `tasks.length` but decremented per attempt → retries corrupted the unfinished-task count. Now recomputed as `ids.size - completedSet.size` after the run loop. |

### TEST_PLAN_FOLLOWED

task §4 — all 5 cases implemented in `tests/audit/handoffContracts.test.js`
(case 5 = one describe block per defect D1–D10).

### FILES_CHANGED

- `src/core/handoffDocValidator.js`: §-token boundary fix.
- `template_project/.claude/ukit/index/handoff-doc-validator.mjs`: identical twin fix.
- `src/core/taskBudgetValidator.js`: `countTestCases` headerless-table fix.
- `template_project/.claude/ukit/index/task-budget-validator.mjs`: identical twin fix.
- `src/core/taskProgressGuard.js`: brace/glob target expansion + malformed-entry reporting.
- `src/core/docContracts.js`: `countLines` helper; used in budgets + archive-suggestions.
- `src/core/compact/contextBudget.js`: `deriveCompactBudget` + positive-integer cap guard.
- `src/core/compact/index.js`: forced lines bypass maxLines; `appendCompactHistory` under `withFileLock`.
- `src/core/experiments/deliberation.js`: `deepFreezeCopy` for arena findings.
- `src/core/experiments/dynamicWorkflow.js`: `budget.remaining` = unfinished tasks.
- `tests/audit/handoffContracts.test.js`: new — 32 tests (cases 1–5 + D1–D10).

### TESTS_ADDED

- `tests/audit/handoffContracts.test.js`: 32 tests — plan gate, budget boundaries,
  malformed progress, twin parity corpus, and one regression per defect.

### VERIFICATION

command: `yarn vitest run tests/audit/handoffContracts.test.js tests/core/handoffDocValidator.test.js tests/core/taskBudgetValidator.test.js tests/core/taskProgressGuard.test.js tests/consistency/docContracts.test.js tests/consistency/executionContractSync.test.js tests/consistency/reviewPanelContract.test.js tests/hooks/compactThresholdHook.test.js`
result: 8 files, 158 tests, all pass (exit 0)
output_excerpt: |
  ✓ tests/audit/handoffContracts.test.js (32 tests) 37ms
  ✓ tests/consistency/executionContractSync.test.js (34 tests) 126ms
  ✓ tests/core/taskBudgetValidator.test.js (25 tests) 6ms
  ✓ tests/core/taskProgressGuard.test.js (11 tests) 6ms
  ✓ tests/core/handoffDocValidator.test.js (14 tests) 60ms
  ✓ tests/hooks/compactThresholdHook.test.js (5 tests) 217ms
  ✓ tests/consistency/docContracts.test.js (24 tests) 1088ms
  ✓ tests/consistency/reviewPanelContract.test.js (13 tests) 3ms
   Test Files  8 passed (8)
        Tests  158 passed (158)

### ISSUES

- Worktree had no `node_modules`; symlinked `../../node_modules` (gitignored) — same
  workaround as TASK-001.
- Fresh worktrees lack gitignored generated files (`CLAUDE.md`, `AGENTS.md`,
  `.claude/agents/`, `.omp/`, `.ukit/`, `.codex/`, `docs/WORKLOG_ARCHIVE.md`), which made
  `docContracts`/`reviewPanelContract` consistency tests fail with ENOENT before any fix.
  Verified environmental (same tests pass in main checkout); copied the generated files
  into the worktree untracked so the suite runs green here. NOTE for orchestrator: these
  untracked copies are byte-identical to the main checkout — exclude them from copy-back
  if untracked files are swept wholesale.
- Milestone commit `dd1843aa` on `handoff/task-004` contains all source+test changes;
  task-file report appended after, left uncommitted per instructions.

### STATUS: PASS

HANDOFF_TO_REVIEWER: yes — audit task with 10 fixed defects; reviewer should re-run the
verification command and spot-check twin parity.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (host limitation — only model available; equals EXECUTOR_MODEL, see minor finding)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/handoffContracts.test.js tests/core/handoffDocValidator.test.js tests/core/taskBudgetValidator.test.js tests/core/taskProgressGuard.test.js tests/consistency/docContracts.test.js tests/consistency/executionContractSync.test.js tests/consistency/reviewPanelContract.test.js tests/hooks/compactThresholdHook.test.js
  result: 158 pass / 0 fail (8 files, exit 0)
TEST_PLAN_COVERAGE: all-followed — cases 1–5 implemented; ≥2 edge cases (boundary + malformed + drift parity); RED_OUTPUT contains real failing-test excerpt (11 RED, D1–D10 named)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: src/core/taskProgressGuard.js:72 — local `escapeRegExp` duplicates the exported `escapeRegExp` in src/core/fileOps.js:30 (same semantics; output/index.js and gitHooks.js already import the shared one). Reuse the shared helper.
    - file: src/core/taskBudgetValidator.js:117 — `countTestCases` now counts a non-canonical header row (e.g. `| Case | Name |` with no separator) as a test case where the old code skipped the first row; direction is safe (overcount → needs_breakdown, never false-ok) and canonical `| # |` headers are handled — noted edge, no change required.
    - executor model unverified — EXECUTOR_MODEL devin/swe-2 == REVIEWER_MODEL devin/swe-2 (host constraint per orchestrator ruling); human please confirm before merge.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All 10 defect fixes verified against source: §-token boundary regex, headerless-table counting, brace/glob target expansion, malformed-entry reporting, trailing-newline line count, positive-integer cap guard, forced-anchor bypass, withFileLock serialization, deep-freeze, and remaining=unfinished-tasks are each correct with real assertions. Twin .mjs files patched byte-identically; corpus parity test confirms. Diff files route-task.mjs/verify-context.mjs/lib/index-core.mjs in the review range belong to commit 7935f8ae (TASK-007/008), not this task.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
