# TASK-004 — Mechanic #10: mechanical validators + panel aggregation scripts

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the two script-enforced gates: `handoff-doc-validator.mjs` (PLAN.md section
order, TASK Task-Gate fields, Executor Report header fields — exit 1 on
violation) and `review-panel-aggregate.mjs` (Agreement Map + consensus verdict
from reviewer verdict blocks — advisory, exit 0). Canonical logic in `src/core/`,
literal `.mjs` twins for user installs (C12 taskBudgetValidator pattern).

## Target Files

- `src/core/handoffDocValidator.js` — (new) `validateHandoffDoc(markdown, kind)` for kind ∈ `plan|task|executor-report`.
- `src/core/reviewPanelAggregate.js` — (new) `aggregatePanelVerdicts(verdicts[])`.
- `template_project/.claude/ukit/index/handoff-doc-validator.mjs` — (new) literal twin CLI, exit 1 on FAIL.
- `.claude/ukit/index/handoff-doc-validator.mjs` — (new) byte-identical twin.
- `template_project/.claude/ukit/index/review-panel-aggregate.mjs` — (new) literal twin CLI, exit 0 always.
- `.claude/ukit/index/review-panel-aggregate.mjs` — (new) byte-identical twin.
- `tests/core/handoffDocValidator.test.js` — (new).
- `tests/core/reviewPanelAggregate.test.js` — (new).

## Progress

- 2026-09-23T21:42+07:00 · milestone: green+verify · last-green: tests/core/handoffDocValidator.test.js 14/14 + tests/core/reviewPanelAggregate.test.js 8/8 + templateParity 3/3 + both CLIs on PLAN.md/TASK-001.md · files: src/core/handoffDocValidator.js, src/core/reviewPanelAggregate.js, template_project/.claude/ukit/index/handoff-doc-validator.mjs, .claude/ukit/index/handoff-doc-validator.mjs, template_project/.claude/ukit/index/review-panel-aggregate.mjs, .claude/ukit/index/review-panel-aggregate.mjs, tests/core/handoffDocValidator.test.js, tests/core/reviewPanelAggregate.test.js · drift: none
- 2026-09-23T22:15+07:00 · milestone: manifest-fix · last-green: settingsHookCoverage 18/18 + handoffDocValidator 14/14 + reviewPanelAggregate 8/8 + templateParity 3/3 + both CLIs exit 0 · files: manifests/platform.full.yaml · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `validateHandoffDoc(validPlan,'plan')` | `{ok:true, failures:[]}` | plan text with §1..§6 + Planner Report + PLANNER_MODEL |
| 2 | edge (structure) | plan missing `§4` heading | `ok:false`, failure names missing section | fixture |
| 3 | edge (ordering) | plan with §3 before §2 | `ok:false`, order violation named | fixture |
| 4 | edge (structure) | task missing `Test Cases` / report missing `RED_OUTPUT` | `ok:false` naming the field | fixtures |
| 5 | edge (empty) | empty string input | `ok:false`, all required sections listed | `''` |
| 6 | unit (happy) | `aggregatePanelVerdicts` with 2×`VERDICT: APPROVED` | `{verdict:'approved'}`, agreement map populated | verdict block texts |
| 7 | edge (consensus) | 1×CRITICAL + 1×APPROVED | `{verdict:'changes_requested'}`, critical finding in highSignal | fixtures |
| 8 | edge (malformed+parity) | one verdict block unparsable; `.mjs` twins byte-identical | `unparsed` names it, exit 0; `fs.equals` true for both pairs | fixtures + files on disk |

## Test Files

- `tests/core/handoffDocValidator.test.js` — cases 1–5 + CLI exit-code case.
- `tests/core/reviewPanelAggregate.test.js` — cases 6–8.

## Verification Commands

```bash
yarn test tests/core/handoffDocValidator.test.js tests/core/reviewPanelAggregate.test.js
yarn test tests/consistency/templateParity.test.js
node .claude/ukit/index/handoff-doc-validator.mjs docs/AI_HANDOFF/PLAN.md docs/AI_HANDOFF/tasks/TASK-001.md
node .claude/ukit/index/review-panel-aggregate.mjs docs/AI_HANDOFF/tasks/TASK-001.md
```

## Acceptance Criteria

- [ ] `validateHandoffDoc(markdown, kind)` enforces: plan → §1..§6 headings in order + `## Planner Report` + `PLANNER_MODEL:`; task → Goal/Target Files/Test Cases/Test Files/Verification Commands/Acceptance Criteria/Dependencies/Interfaces + Status field; executor-report → EXECUTOR_TOOL/EXECUTOR_MODEL/EXECUTOR_SUBAGENT/RED_OUTPUT.
- [ ] CLI prints `FAIL <file>: <rule>` per violation, `PASS` when clean; exit 1/0 respectively.
- [ ] `aggregatePanelVerdicts` returns `{agreementMap, verdict, highSignal, unparsed}`; consensus rules per SPEC §5 FR-008.
- [ ] Both `.mjs` twins byte-identical between `template_project/` and `.claude/`; behavior-identical to `src/core/` canonical (tested).
- [ ] All Verification Commands PASS.

## Dependencies

- (none)

## Interfaces

- Consumes: handoff doc formats from `docs/AI_HANDOFF/tasks/_TEMPLATE.md` + PLAN.md contract; verdict block format from `code-reviewer.md`.
- Produces: `validateHandoffDoc(markdown, kind) → {ok:boolean, failures:string[]}`; `aggregatePanelVerdicts(verdicts:string[]) → {agreementMap:[{finding,members[]}], verdict:'approved'|'approved_minor'|'changes_requested', highSignal:[{finding,members[]}], unparsed:string[]}`; CLIs `handoff-doc-validator.mjs <file...>` (exit 1 on fail) and `review-panel-aggregate.mjs <file...>` (exit 0).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Validator is a REAL gate (exit 1), unlike task-budget-validator which is advisory
(exit 0) — keep that difference explicit in the file header so a future edit
doesn't "fix" the exit code. Invocation wiring (P2 + R5 text) lives in TASK-003's
handoff-fullstack.md edits to keep same-wave Target Files disjoint — the CLI
contract named there is the one specified here.

### 2026-09-23 · planner · devin/swe-2 — task-budget validator dismissal
`task-budget-validator.mjs` verdict: `needs_breakdown` (8 target files > 3).
Dismissed: 6 of the 8 are byte-identical mirror twins (`template_project/` ↔
`.claude/`) and canonical↔twin pairs that MUST ship in one task — splitting them
across waves leaves parity tests red mid-cycle. Effective novel-file count is 4.

---

<!--
Phase 3 executor append Executor Report below this line.
-->
## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecTask004
RED_OUTPUT: |
  FAIL  tests/core/handoffDocValidator.test.js — Failed to load url ../../src/core/handoffDocValidator.js (module did not exist)
  FAIL  tests/core/reviewPanelAggregate.test.js — Failed to load url ../../src/core/reviewPanelAggregate.js (module did not exist)
  Test Files  2 failed (2) · Tests  no tests
SUMMARY: Implemented mechanic #10 — canonical validateHandoffDoc (plan §1..§6 order + Planner Report/PLANNER_MODEL; task sections + Status + embedded Executor Report fields; executor-report header fields) and aggregatePanelVerdicts (Agreement Map, consensus verdict, high-signal, unparsed), each with a literal .mjs CLI twin in template_project/ and .claude/ (validator exits 1 on violation; aggregator advisory exit 0).
TEST_PLAN_FOLLOWED: task §Test Cases — all 8 cases covered (cases 1-5 + CLI exit-code in handoffDocValidator.test.js; cases 6-8 in reviewPanelAggregate.test.js)
FILES_CHANGED:
  - src/core/handoffDocValidator.js: new — validateHandoffDoc(markdown, kind)
  - src/core/reviewPanelAggregate.js: new — parseVerdictBlock + aggregatePanelVerdicts
  - template_project/.claude/ukit/index/handoff-doc-validator.mjs: new — literal twin CLI, exit 1 on FAIL
  - .claude/ukit/index/handoff-doc-validator.mjs: new — byte-identical twin (gitignored install artifact)
  - template_project/.claude/ukit/index/review-panel-aggregate.mjs: new — literal twin CLI, exit 0 always
  - .claude/ukit/index/review-panel-aggregate.mjs: new — byte-identical twin (gitignored install artifact)
  - tests/core/handoffDocValidator.test.js: new — 14 tests
  - tests/core/reviewPanelAggregate.test.js: new — 8 tests
TESTS_ADDED:
  - tests/core/handoffDocValidator.test.js: plan happy/missing-§4/out-of-order/no-PLANNER_MODEL, task happy/missing-Test-Cases/missing-Status/report-ok/report-missing-RED_OUTPUT, report happy/missing-RED_OUTPUT, empty plan/task, CLI exit 0/1
  - tests/core/reviewPanelAggregate.test.js: 2-approve consensus, 1-critical→changes_requested + high-signal, malformed→unparsed, 2×changes-requested, empty panel, CLI exit-0 + map output, twin byte parity
VERIFICATION:
  command: yarn test tests/core/handoffDocValidator.test.js tests/core/reviewPanelAggregate.test.js
  result: 22 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/reviewPanelAggregate.test.js (8 tests) 55ms
    ✓ tests/core/handoffDocValidator.test.js (14 tests) 56ms
    Test Files  2 passed (2)
    Tests  22 passed (22)
  command: yarn test tests/consistency/templateParity.test.js
  result: 3 pass / 0 fail
  output_excerpt: |
    ✓ tests/consistency/templateParity.test.js (3 tests) 8ms
    Tests  3 passed (3)
  command: node .claude/ukit/index/handoff-doc-validator.mjs docs/AI_HANDOFF/PLAN.md docs/AI_HANDOFF/tasks/TASK-001.md
  result: exit 0
  output_excerpt: |
    PASS docs/AI_HANDOFF/PLAN.md
    PASS docs/AI_HANDOFF/tasks/TASK-001.md
  command: node .claude/ukit/index/review-panel-aggregate.mjs docs/AI_HANDOFF/tasks/TASK-001.md
  result: exit 0
  output_excerpt: |
    AGREEMENT_MAP:
      (none)
    HIGH_SIGNAL:
      (none)
    UNPARSED: (none)
    VERDICT: approved_minor
ISSUES: none — worktree lacked gitignored .claude/ukit + node_modules; repaired locally (node_modules symlink to main checkout, .claude/.omp mirrored from template_project); neither enters the diff.
HANDOFF_TO_REVIEWER: yes — STATUS DONE, all §Verification Commands pass fresh in this turn.
NEXT: ready for review

## Executor Report (fix round 1)

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:FixTask004
SUMMARY: Fixed the sole critical finding — registered `handoff-doc-validator.mjs` and `review-panel-aggregate.mjs` in `manifests/platform.full.yaml` as `type: config` entries (`ukit-index-handoff-doc-validator-script`, `ukit-index-review-panel-aggregate-script`) mirroring the `ukit-index-task-budget-validator-script` entry (sourceTemplate/targetPath `.claude/ukit/index/<name>.mjs`, `mergeStrategy: overwrite_with_backup`, `packs: [core]`), placed immediately after that entry with a comment referencing BUG-C21-14.
FILES_CHANGED:
  - manifests/platform.full.yaml: +26 lines — two `type: config` entries after `ukit-index-task-budget-validator-script` (~line 1818)
TESTS_ADDED: none — existing `tests/manifest/settingsHookCoverage.test.js` is the regression gate (was 1 fail / 17 pass on HEAD; now 18/18 pass)
VERIFICATION:
  command: yarn test tests/manifest/settingsHookCoverage.test.js
  result: 18 pass / 0 fail
  output_excerpt: |
    ✓ tests/manifest/settingsHookCoverage.test.js (18 tests) 62ms
    Tests  18 passed (18)
  command: yarn test tests/core/handoffDocValidator.test.js tests/core/reviewPanelAggregate.test.js
  result: 22 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/reviewPanelAggregate.test.js (8 tests) 61ms
    ✓ tests/core/handoffDocValidator.test.js (14 tests)
    Tests  22 passed (22)
  command: yarn test tests/consistency/templateParity.test.js
  result: 3 pass / 0 fail
  output_excerpt: |
    ✓ tests/consistency/templateParity.test.js (3 tests) 9ms
    Tests  3 passed (3)
  command: node .claude/ukit/index/handoff-doc-validator.mjs docs/AI_HANDOFF/PLAN.md docs/AI_HANDOFF/tasks/TASK-001.md
  result: exit 0
  output_excerpt: |
    PASS docs/AI_HANDOFF/PLAN.md
    PASS docs/AI_HANDOFF/tasks/TASK-001.md
  command: node .claude/ukit/index/review-panel-aggregate.mjs docs/AI_HANDOFF/tasks/TASK-001.md
  result: exit 0
  output_excerpt: |
    VERDICT: approved_minor
ISSUES: none — worktree again lacked gitignored `.claude/ukit`, `.claude/hooks`, `.omp` and `node_modules`; repaired locally (node_modules symlink to main checkout, mirrors copied from template_project/); none enter the diff. Minor finding (unanchored VERDICT regex, reviewPanelAggregate.js:46) left as-is per reviewer note — harmless, advisory tool.
HANDOFF_TO_REVIEWER: yes — critical finding resolved, all §Verification Commands + coverage test pass fresh in this turn.
NEXT: ready for re-review

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/manifest/settingsHookCoverage.test.js
  result: 18 pass / 0 fail
  command: yarn test tests/core/handoffDocValidator.test.js tests/core/reviewPanelAggregate.test.js
  result: 22 pass / 0 fail
  command: yarn test tests/consistency/templateParity.test.js
  result: 3 pass / 0 fail
  command: node .claude/ukit/index/handoff-doc-validator.mjs docs/AI_HANDOFF/PLAN.md docs/AI_HANDOFF/tasks/TASK-001.md
  result: exit 0 — PASS both files
  command: node .claude/ukit/index/review-panel-aggregate.mjs docs/AI_HANDOFF/tasks/TASK-001.md
  result: exit 0 — VERDICT: approved_minor
TEST_PLAN_COVERAGE: all-followed — fix adds no new tests; settingsHookCoverage.test.js is the standing regression gate for the manifest gap and now passes 18/18.
FINDINGS:
  critical: none — manifest gap resolved: manifests/platform.full.yaml:1822-1841 registers both scripts as type:config entries (sourceTemplate/targetPath .claude/ukit/index/<name>.mjs, mergeStrategy overwrite_with_backup, enabledByDefault, packs:[core]), mirroring ukit-index-task-budget-validator-script with a BUG-C21-14 comment.
  important: none
  minor:
    - file: src/core/reviewPanelAggregate.js:39 — VERDICT regex matches anywhere in text (not scoped to a `## Reviewer Verdict` block); harmless for an advisory exit-0 tool, left as-is per prior round.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Same-model review (executor and reviewer both devin/swe-2) — waived per human-approved Model-Tier Guard Override in PLAN.md §Model-Tier Guard Override (C46/C49 precedent). Fix is minimal and correct: 26-line manifest addition, no code churn.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49 precedent, recorded in PLAN.md)
