# TASK-005 — Code-reviewer: solution-discipline rubric, three mirror copies (roadmap PT-04)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-04), §3

## Goal

Extend the code-reviewer agent's review lenses with 5 evidence-first solution-discipline questions (duplicate semantics, stdlib/native sufficiency, guard-dropping simplification, shared root cause, speculative abstraction) plus the "never grade brevity" rule, in all three loaded copies — while keeping the sidecar diff mode non-blocking and every existing verdict/model-isolation contract intact.

## Target Files

- `templates/.claude/agents/code-reviewer.md` — canonical edit: new review-order step (or 6a) "Solution fit" with the 5 questions + no-brevity rule
- `.claude/agents/code-reviewer.md` — active twin; byte-identical to template → sync via `cp`
- `templates/.omp/agents/code-reviewer.md` — omp mirror: same rubric in body; frontmatter untouched
- `tests/consistency/solutionDisciplineReviewerRubric.test.js` — (new) the consistency test below

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->
- 2026-09-14T00:45:41+0700 · milestone: RED→GREEN→verify · last-green: `yarn vitest run tests/consistency/solutionDisciplineReviewerRubric.test.js tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js` = 81/81 pass · files: docs/AI_HANDOFF/tasks/TASK-005.md, tests/consistency/solutionDisciplineReviewerRubric.test.js, templates/.claude/agents/code-reviewer.md, templates/.omp/agents/code-reviewer.md, .claude/agents/code-reviewer.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | all 5 rubric questions in Claude template | anchors present: `duplicate`…`same semantics`, `standard library` (or `stdlib`), `validation, security, accessibility`, `root cause`, `speculative` | current reviewer lacks them (RED) |
| 2 | happy (mirror integrity) | byte-twin equality | template byte-equals `.claude/agents/code-reviewer.md` | drift fails |
| 3 | edge (omp fidelity) | omp copy gains rubric, keeps contracts | omp body has the 5 anchors AND `APPROVED`, `APPROVED-WITH-MINOR`, `CHANGES-REQUESTED`, `CRITICAL` AND `REVIEW_TARGET_TYPE`; frontmatter tools unchanged (read-only) | ompAgentParity expectations |
| 4 | edge (no LOC grading) | brevity never counts as quality; sidecar stays advisory | `Never grade brevity or line count as a quality win` present; `STATUS: clean | issues-found` + non-blocking/advisory wording of Sidecar Diff Review unchanged | current sidecar section |
| 5 | regression | severity ladder + model isolation intact | `must differ from the executor` and the 4-step severity ladder wording still present | current text |

## Test Files

- `tests/consistency/solutionDisciplineReviewerRubric.test.js` — contains tests 1–5.

## Verification Commands

```bash
yarn vitest run tests/consistency/solutionDisciplineReviewerRubric.test.js tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured, GREEN after patch.
- [ ] Each rubric question requires evidence (file:line + construct + why) in findings; findings are advisory for the daily sidecar, unchanged for handoff Code Review gating.
- [ ] No automatic delete-list execution; reviewer never edits; sidecar launch conditions unchanged (only after write+verify evidence).
- [ ] Byte-twin synced via `cp`; omp frontmatter untouched; no new dependency.
- [ ] Both consistency suites green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: canonical ladder wording from `docs/AI_HANDOFF/PLAN.md` §3 (rubric mirrors ladder terms: reuse/same semantics, stdlib, root cause, speculative).
- Produces: rubric wording in all three code-reviewer copies. Phase 4 of this cycle's own pipeline exercises it (reviewer model ≠ executor model). No code symbols.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Task-budget validator: `VERDICT: needs_breakdown` on target-file-count (4 bullets > 3). Dismissal: same mirror architecture as TASK-004 — one canonical file plus two suite-mandated mirrors (`configDocsSync.test.js`, `ompAgentParity.test.js`); splitting mirrors out would manufacture a dependency for a `cp` with no review value. Keep the rubric questions as compact bullets in the existing review-order list — do not grow the verdict output format (it is parsed downstream by the orchestrator). Live trigger-accuracy runs (skill-quality) need a live model — queued in `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md`, not this cycle.

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  `yarn vitest run tests/consistency/solutionDisciplineReviewerRubric.test.js` — exit code 1
  FAIL tests/consistency/solutionDisciplineReviewerRubric.test.js > test 3 — edge (omp fidelity): omp copy gains the rubric and keeps every contract > omp body contains all 5 rubric anchors
  AssertionError: missing anchor: same semantics — expected false to be true // Object.is equality
  FAIL ... > test 4 — edge (no LOC grading) > omp mirror states "Never grade brevity or line count as a quality win"
  AssertionError: expected false to be true // Object.is equality
  (further failures: test 1 Solution fit step + all 5 anchors absent from Claude template; test 4 Claude template no-brevity rule absent; test 3 omp no-brevity rule absent)
  Tests  11 failed | 13 passed (24)
  Test Files  1 failed (1)
Verification Output: |
  $ yarn vitest run tests/consistency/solutionDisciplineReviewerRubric.test.js tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js
   ✓ tests/consistency/configDocsSync.test.js (26 tests) 14ms
   ✓ tests/consistency/solutionDisciplineReviewerRubric.test.js (24 tests) 4ms
   ✓ tests/consistency/ompAgentParity.test.js (31 tests) 23ms
   Test Files  3 passed (3)
   Tests  81 passed (81)
   Duration  220ms
Status: PASS
Note: Worktree `.claude/` and `.ukit/` are gitignored and absent on a fresh checkout, so I bootstrapped `.claude/agents/` (copied from the main checkout, then overwrote `code-reviewer.md` via `cp` from the edited template) and copied `CLAUDE.md`/`AGENTS.md`/`.ukit/storage/config.json` from the main checkout purely so `configDocsSync` could run — same bootstrap TASK-003/004 documented. Those gitignored files are not part of the change set. omp frontmatter untouched (model `@smart`, tools `["read","grep","glob","bash"]`); sidecar diff review stays non-blocking/advisory; no automatic delete-list. Milestone commit `6be37cb` on `handoff/task-005`. No INDEX.md edit (as instructed). No version bump, no publish.

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
