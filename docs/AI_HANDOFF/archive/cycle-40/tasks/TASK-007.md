# TASK-007 — Finalize: docs sync, version bump, archive note

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §12, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the cycle's user-facing surface: docs/CHANGELOG/version bump reflecting the hook
  performance work, and ensure `docs/AI_REPORT/archive/2026-09-20-PERFORMANCE.md` is staged for
archive into `docs/AI_HANDOFF/archive/cycle-40/` (Phase F creates the dir — this task
writes the archive note + confirms every report item is closed).

## Target Files

- `package.json` — version `2.7.4` → `2.7.5` (patch)
- `CHANGELOG.md` — entry for the module-step work (P3/P4/P5/P6)
- `docs/WORKLOG.md` — cycle summary entry
- `docs/STATUS.md` — refresh current state
- `docs/UKIT_INTERNALS.md` — module-step contract summary (if TASK-006 didn't cover)
- `docs/AI_HANDOFF/archive-note.md` (or top-of-file note in the report) — mapping
  report items → tasks: P1=done(C39), P2=done(C39), P3=TASK-004, P4=TASK-002+TASK-003,
  P5=TASK-006, P6=TASK-005+TASK-006, archive-target=`archive/cycle-40/`

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `yarn test` full suite green | exit 0 | — |
| 2 | regression | `yarn test:artifact` / `release:verify` package integrity | exit 0 | version bumped |
| 3 | edge | report-item coverage checklist: every P-item mapped to a done task | complete mapping in archive note | done INDEX |

## Test Files

- N/A — doc/release task; verification = full suite + release verify + coverage checklist.

## Verification Commands

```bash
yarn test
yarn test:artifact
node ./scripts/release/verify-release.mjs
npm publish --dry-run   # pre-verification only; orchestrator runs real publish
```

## Acceptance Criteria

- [ ] `package.json` version = CHANGELOG top entry version.
- [ ] `npm publish` executed by orchestrator at R5 and `npm view
  @ngockhoale/ukit version` == `package.json` version (Release Policy:
  bump without publish is not a release — recorded so the cycle cannot
  close on a git-only bump).
- [ ] Full suite + artifact + release verify green.
- [ ] Archive note maps ALL report items; report file ready for `archive/cycle-40/`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-006 (and transitively all prior tasks)

## Interfaces

- Consumes: done statuses of TASK-001..006; release policy in CLAUDE.md
  (npm publish is orchestrator-run — this task prepares, does not publish).
- Produces: `2.7.5` release candidate; archive-ready report.

## Executor Report

- **Status: PASS** — commit `9d8eeea8` on `handoff/task-007`.
- Files: `package.json` (2.7.4→2.7.5), `CHANGELOG.md` (2.7.5 entry), `docs/WORKLOG.md` (C40 summary), `docs/STATUS.md` (freshness + active-work entry), `docs/UKIT_INTERNALS.md` (module-step contract bullet added under existing "Hook budget" — no duplication), `docs/AI_HANDOFF/archive-note.md` (new — all P1–P6 items mapped to done tasks; archive target `archive/cycle-40/`).
- Environment fix (not committed, gitignored): worktree lacked installed copies — ran `node bin/ukit install` + copied generated live files (`CLAUDE.md`, `AGENTS.md`, `docs/WORKLOG_ARCHIVE.md`) from main repo.
- Tests: `yarn test` → **210 files / 3158 tests all PASS** (an earlier run showed 4 render-drift failures from a mid-run file-state race; files restored from main, isolated + full reruns green). `yarn test:artifact` → 18/18 PASS.
- `node ./scripts/release/verify-release.mjs` → **All release checks passed.**
- `npm publish --dry-run` → OK, `@ngockhoale/ukit@2.7.5`, 514 files, 2.2 MB tarball (pre-verify only; real publish is orchestrator-run at R5 per Release Policy).

## Reviewer Verdicts
- opus-r1: APPROVED-WITH-MINOR — mapping + version verified, no premature publish claims; findings: (1) stray docs/AI_REPORT/archive/.gitkeep — REMOVED in R4.5; (2) CHANGELOG said TASK-001..006 — corrected to ..007.
- EXECUTOR_MODEL: claude-sonnet-4-6
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
