# TASK-017 — Fix task-budget validator false `missing-field` + target-file miscount on real task files

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (Cycle C13)

## Goal

The shipped task-budget validator mis-parses every task file written per `_TEMPLATE.md`:
(a) it looks up the exact heading `## Test Cases` but the template heading is
`## Test Cases (REQUIRED — TDD)`, so every conformant file gets a false `missing-field` reason
and `test-case-count` silently never runs on real files; (b) `countTargetFiles` counts indented
sub-bullets, inflating `target-file-count` (TASK-016.md: counted 12, real paths 6). Fix both
in `src/core/taskBudgetValidator.js`, port byte-for-byte into the shipped CLI twin, and pin
src↔twin parity with tests.

## Target Files

- `src/core/taskBudgetValidator.js` — normalized section lookup (strip trailing parenthetical from heading keys as a fallback after exact match) + `countTargetFiles` counts only column-0 bullets (`/^-\s+\S/`)
- `templates/.claude/ukit/index/task-budget-validator.mjs` — port both changes (tracked shipped twin; the gitignored active mirror `.claude/ukit/index/task-budget-validator.mjs` is refreshed main-tree post-copy-back — one logical unit, see Verification)
- `tests/core/taskBudgetValidator.test.js` — regression + edge + src↔twin parity tests

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <comma-separated paths> · drift: none|<one line why>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (bug fix) | minimal task file using the REAL template heading `## Test Cases (REQUIRED — TDD)` validates | RED on current code (`missing-field` false positive), GREEN after fix: `{verdict:'ok', reasons:[]}` | fixture string with exact `_TEMPLATE.md` headings: `## Goal`, `## Target Files` (1 bullet), `## Test Cases (REQUIRED — TDD)` (1 row), `## Verification Commands` (```bash fence with `yarn vitest run tests/x.test.js`) |
| 2 | happy | `test-case-count` now reaches real files | same real heading with 9 table rows → `verdict:'needs_breakdown'` and the `test-case-count` reason detail contains `9` | 9-row table fixture with real heading |
| 3 | edge (structural) | indented sub-bullets are not target files | `## Target Files` with 2 top-level bullets + 5 indented sub-bullets → no `target-file-count` reason (verdict `ok`) | nested-bullet fixture modeled on TASK-016.md |
| 4 | edge (boundary) | target-file threshold unchanged | exactly 3 top-level bullets → `ok`; 4 → `target-file-count` detail contains `4` | boundary fixture |
| 5 | edge (negative) | genuinely wrong heading is still flagged | section named `## Testing` → `missing-field` reason still present (normalization must not over-match) | wrong-heading fixture |
| 6 | edge (malformed) | empty / null / random prose never throw | `validateTaskFile('')`, `validateTaskFile(null)`, random prose → `needs_breakdown` with `missing-field` reasons, no exception | existing FIXTURE_EMPTY / FIXTURE_RANDOM |
| 7 | parity | src ↔ templates twin identical | import `validateTaskFile` from `templates/.claude/ukit/index/task-budget-validator.mjs` (side-effect-free: `import.meta.url` main-guard) and assert same `verdict` AND deep-equal `reasons` as src for fixtures 1 and 2 | both modules |

## Test Files

- `tests/core/taskBudgetValidator.test.js` — extend the existing suite (keep all current cases green).

## Verification Commands

```bash
yarn vitest run tests/core/taskBudgetValidator.test.js
node --check templates/.claude/ukit/index/task-budget-validator.mjs
```

Main tree, after copy-back (gitignored active mirror never travels from worktrees — C11/C12
learning). Refresh so the planner protocol's actual CLI path picks up the fix:

```bash
cp templates/.claude/ukit/index/task-budget-validator.mjs .claude/ukit/index/task-budget-validator.mjs
```

## Acceptance Criteria

- [ ] Shipped CLI `node templates/.claude/ukit/index/task-budget-validator.mjs` on a conformant
  fixture file (write one to a temp path) prints `VERDICT: ok` — no false `missing-field`.
- [ ] A 9-row table under the real heading produces a `test-case-count` reason (criterion reaches
  real files).
- [ ] Indented sub-bullets no longer inflate `target-file-count`; the 3-bullet threshold is unchanged.
- [ ] `## Testing` still yields `missing-field`; empty/null/prose inputs never throw.
- [ ] Parity test proves src and templates twin return identical verdict+reasons on the new fixtures.
- [ ] All pre-existing cases in `tests/core/taskBudgetValidator.test.js` still pass; no
  `DEFAULT_CRITERIA` or estimator changes; CLI contract (first line `VERDICT:`, always exit 0) unchanged.

## Dependencies

- (none)

## Interfaces

- Consumes: (none) — pure module + self-contained CLI.
- Produces: `validateTaskFile(markdown, criteria?) → { verdict: 'ok'|'needs_breakdown', reasons: [{criterion, detail}] }` — signature and reason-shape UNCHANGED (callers: `tests/core/taskBudgetValidator.test.js`, ship-contract test, planner protocol). CLI contract unchanged: first stdout line `VERDICT: …`, one `REASON: <criterion>: <detail>` per reason, always exit 0.

---

## Discussion

### 2026-09-12 · planner · bao-opus
Audit evidence: `node templates/.claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-016.md`
returns `VERDICT: needs_breakdown` with a FALSE `missing-field: required section '## Test Cases' is
missing or empty` (the file's heading is `## Test Cases (REQUIRED — TDD)`) plus
`target-file-count: 12` (real paths: 6 — indented export sub-bullets counted). The C12 suite stayed
green because every fixture in the test file uses the bare `## Test Cases` heading. The installed
mirror `.claude/ukit/index/task-budget-validator.mjs` is currently byte-identical to the templates
twin (`diff` empty) — keep it that way.

Validator gate note (2026-09-12, planner): current validator verdict on THIS file is
`needs_breakdown` with a single `missing-field: required section '## Test Cases' is missing or empty`
— dismissed: the section exists under the template-mandated heading `## Test Cases (REQUIRED — TDD)`;
the false positive IS Bug (a) this task fixes. No other reasons fired (targets/tests/minutes ok).

→ @executor: fix (a) as a normalized FALLBACK after exact match (strip only a trailing
`\s*\([^)]*\)\s*$` from the heading key); keep quoting the canonical name in `missing-field`
details. Fix (b) as `/^-\s+\S/` (column-0 bullets only). Do NOT touch `DEFAULT_CRITERIA`, the
minute estimator, the fence parser, or the template heading (published contract). Note: this task
file is being validated by the CURRENT (buggy) validator — with the real template heading it would
false-fire `missing-field` today; that is the bug this task fixes, not a defect in this file.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
- 2026-09-12T09:01:50-07:00 · milestone: red-green-verify · last-green: targeted task-budget-validator suite passed (20 tests) and shipped twin syntax check passed · files: src/core/taskBudgetValidator.js, templates/.claude/ukit/index/task-budget-validator.mjs, tests/core/taskBudgetValidator.test.js · drift: none
- 2026-09-12T09:02:05-07:00 · milestone: verification-fresh · last-green: required targeted test command passed (20 tests) and node --check passed · files: src/core/taskBudgetValidator.js, templates/.claude/ukit/index/task-budget-validator.mjs, tests/core/taskBudgetValidator.test.js · drift: none

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
RED_OUTPUT: yarn vitest run tests/core/taskBudgetValidator.test.js failed with 3 tests failing: real template heading returned missing-field, test-case-count reason was absent, and indented target sub-bullets produced target-file-count 6.
Verification Output: yarn vitest run tests/core/taskBudgetValidator.test.js passed: 1 test file, 20 tests; node --check templates/.claude/ukit/index/task-budget-validator.mjs passed with exit code 0.
Status: PASS
Note: none

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/taskBudgetValidator.test.js && node --check templates/.claude/ukit/index/task-budget-validator.mjs
  result: 20 pass / 0 fail; syntax check exit 0
TEST_PLAN_COVERAGE: all-followed — §4 cases 1-5 and 7 implemented as new tests; case 6 (malformed empty/null/prose never throw) covered by pre-existing case 4/4b in the same suite, exactly as the plan stated. RED_OUTPUT in the executor report names the 3 concrete pre-fix failures — real evidence.
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/core/taskBudgetValidator.test.js:203 — FIXTURE_NINE_REAL_TEMPLATE_CASES duplicates FIXTURE_REAL_TEMPLATE_OVER (line 168; identical value). Alias one to the other.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Acceptance criteria re-verified on the shipped twin: conformant real-heading fixture → `VERDICT: ok` exit 0; TASK-016.md false `missing-field` gone and target count now 7 = exact column-0 bullet lines (the Goal's "real paths 6" was a stale planner estimate, not a code defect). Active gitignored mirror `.claude/ukit/index/task-budget-validator.mjs` byte-identical to the twin. Scope discipline held: DEFAULT_CRITERIA, minute estimator, fence parser, and CLI contract untouched. Regression net beyond the targeted suite also green: ship-contract tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs 4/4 (plain-node), tests/integration/packageArtifact.test.js 7/7, tests/handoff/cycle12/taskWatchdog.test.mjs exit 0.
