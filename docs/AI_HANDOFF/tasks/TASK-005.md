# TASK-005 — Finalize C39: docs sync, version bump + publish, archive the report

- Status: `done`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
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

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT: N/A — docs/finalize task; §Test Cases are command checks, not a
  new failing test file. Genuine RED WAS observed during verification: a
  fresh-worktree scoped run showed `Test Files 26 failed | Tests 32 failed`
  (missing gitignored artifacts `.claude/settings.json`/`WORKLOG_ARCHIVE.md`,
  install-rewritten root CLAUDE.md/AGENTS.md) plus ONE real code gap caught by
  `tests/consistency/hookWatchdogCoverage.test.js`: TASK-001's new gate-first
  `node -e` probe in `templates/.claude/hooks/session-episode.sh:24` was an
  unarmed inline spawn. Fixed in this task by arming the standard
  `HOOK_DEADLINE_MS` self-deadline inside the probe (template + installed
  mirror, byte-identical).

### Bump decision

`templates/` changed this cycle (TASK-001 `session-episode.sh`) → Release
Policy bump REQUIRED and executed: `package.json` 2.7.3 → 2.7.4. Real
`npm publish` is deferred to the orchestrator post-merge per the C38/C37
precedent; `npm publish --dry-run` verified below.

### Verification Output

```
$ grep -rn "AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT" docs/ --include='*.md' | grep -v archive
docs/AI_HANDOFF/PLAN.md:13:`docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md`: the 4 deferred
docs/AI_HANDOFF/PLAN.md:97:Reviewer: ... Sources read: PLAN.md, SPEC.md, `docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` only.
docs/AI_HANDOFF/SPEC.md:3:Cycle: C39 · Base: main · Source: `docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` (145 lines, read in full by planner).
docs/AI_HANDOFF/SPEC.md:93:  `docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` into
docs/AI_HANDOFF/tasks/TASK-005.md:18:`docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` into
```
→ Only historical planning records (PLAN/SPEC/this task's own spec text) —
  allowed per Test Case 4. Live docs repointed to the archive path:
  RUN.md (Goal line), ACTIVE.md (Goal line), INDEX.md (Updated line), and
  docs/AI_REPORT/2026-09-20-PERFORMANCE.md (source citation). The report file
  itself stays at docs/AI_REPORT/ until the orchestrator's Phase F move;
  Test Case 3's `test -f` pair passes once that move lands.

```
$ npm publish --dry-run
npm notice version: 2.7.4
npm notice filename: ngockhoale-ukit-2.7.4.tgz
npm notice package size: 2.2 MB · unpacked size: 7.1 MB · total files: 510
+ @ngockhoale/ukit@2.7.4   (dry-run)
```

`npm view @ngockhoale/ukit version` still returns 2.7.3 pre-publish —
Test Case 2 parity is verified by the orchestrator immediately after its
real publish (package.json side = 2.7.4, confirmed).

```
$ yarn test tests/hooks/ tests/cli/ tests/consistency tests/manifest
Test Files  99 passed (99)
Tests  1547 passed (1547)   Duration 60.51s
```
(Required `yarn install` + `node bin/ukit install` + `yarn docs:render` +
`docs/WORKLOG_ARCHIVE.md` copied from the main tree inside the worktree —
all gitignored live/generated artifacts absent in a fresh worktree.)

- Status: done — awaiting review
- Note:
  - Docs synced: WORKLOG C39 entry retitled + extended with TASK-002..005
    outcomes and measurements; CHANGELOG 2.7.4 entry added;
    INDEX.md marks C39 last completed with all tasks done; ACTIVE.md →
    `closing` / `finalize (TASK-005)`; RUN.md → Phase I4.
  - One real code fix beyond docs scope: watchdog arm added to the
    session-episode gate probe (consistency-guard gap left by wave 1).
  - Report file NOT moved — orchestrator owns the Phase F archive move;
    no live doc links the old path, so the move is link-safe.
  - No `npm publish` run (dry-run only) — orchestrator publishes per
    release-policy split.
