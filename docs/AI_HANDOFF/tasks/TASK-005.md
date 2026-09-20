# TASK-005 — Finalize C39: docs sync, version bump + publish, archive the report

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `S`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-006
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Close the cycle: sync docs (WORKLOG entry already started by TASK-001 —
finalize it; CHANGELOG; STATUS if touched), decide + execute the version
bump (expected: yes — `templates/` changed, so Release Policy requires
`npm publish` in the same cycle), and move
`docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` into
`docs/AI_HANDOFF/archive/cycle-39/`.

## Target Files

- `docs/WORKLOG.md` — final C39 entry (outcomes + measurements + publish version).
- `CHANGELOG.md` — new version entry (only if bump happens; expected yes).
- `package.json` — version bump (2.7.3 → next patch).
- `docs/AI_HANDOFF/archive/cycle-39/2026-09-20-AI_REVIEW_BUGS_REPORT.md` — moved report (orchestrator may create the archive dir in Phase F; this task ensures the file lands there and no live doc still links the old path).
- `docs/AI_HANDOFF/INDEX.md` + `docs/AI_HANDOFF/ACTIVE.md` — cycle-close updates (last completed C39).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `npm publish --dry-run` succeeds with the bumped version | dry-run output lists the new version, no missing-file errors | package.json bumped |
| 2 | regression | `npm view @ngockhoale/ukit version` equals `package.json` version after publish | identical strings (Release Policy: npm and git never diverge) | post-publish check |
| 3 | edge | report file exists at the archive path and is gone from `docs/AI_REPORT/` | `test -f docs/AI_HANDOFF/archive/cycle-39/2026-09-20-AI_REVIEW_BUGS_REPORT.md` && `! test -f docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` | after the move |
| 4 | edge (different kind) | no live docs reference the report's old path | `grep -rn "AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT" docs/ --include='*.md'` returns only archive-internal or historical entries; RUN.md/INDEX/ACTIVE don't link the stale path | after the move |

Docs/finalize tasks run verification as commands rather than a new test file — the checks above ARE the test cases (per template: config/doc-only work documents its manual verification).

## Test Files

- `(none)` — doc/finalize task; the shell checks in §Test Cases + §Verification Commands are the verification.

## Verification Commands

```bash
grep -rn "AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT" docs/ --include='*.md' | grep -v archive
npm publish --dry-run
npm publish
npm view @ngockhoale/ukit version   # must equal package.json version
yarn test tests/hooks/ tests/cli/ tests/consistency tests/manifest   # final scoped green
```

## Acceptance Criteria

- [ ] Mọi check ở §Test Cases PASS (version parity, file move, no stale links).
- [ ] If `templates/` changed this cycle: bump + publish done; `npm view` == `package.json`.
- [ ] If no shipped surface changed (all tasks closed as accept/evidence): bump
      decision documented in Executor Report with reasoning — Release Policy
      still satisfied either way.
- [ ] WORKLOG + CHANGELOG updated; INDEX.md shows C39 as last completed cycle.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004 — all must be `done`/`approved` before finalize runs.

## Interfaces

- Consumes: TASK-001..004 Executor Reports (measurements + closure evidence
  feed the WORKLOG/CHANGELOG wording); orchestrator's Phase F archive dir
  `docs/AI_HANDOFF/archive/cycle-39/`.
- Produces: published npm version; report file at its archive path — no
  downstream task depends on code interfaces from this task.

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
The archive move happens during Phase F / this task — whichever runs first;
the task owns verifying the file landed and no stale links remain. Version
bump is EXPECTED (TASK-001 touches `templates/.claude/hooks/`) but the task
must still document the decision either way per Release Policy.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
