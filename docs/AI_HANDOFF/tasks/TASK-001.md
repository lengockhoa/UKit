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

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | DOC-201 context-layer docs selected + bounded in route | `tests/index/taskRouting.test.js` exits 0 | current HEAD |
| 2 | unit | DOC-202 capability matrix: every capability tested/observed/unknown | `tests/consistency/hostCapabilityMatrix.test.js` exits 0 | current HEAD |
| 3 | unit | DOC-203 contract validator: links/versions/vars/commands/budgets | `tests/consistency/docContracts.test.js` exits 0 | current HEAD |
| 4 | edge (integration) | DOC-204 `ukit doctor --docs` surfaces diagnostics, no new user command | `yarn doctor --docs` exits 0 | current HEAD |
| 5 | edge (boundary) | DOC-205 bug-doc consolidation preserves index input | `tests/consistency/bugDocs.test.js` exits 0 AND `yarn bug:triage --help` exits 0 | current HEAD |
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
yarn bug:triage --help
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
