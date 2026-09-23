# TASK-010 — memory --user flag + doctor section + README classification

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 5 surface + docs)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011 (memory/doctor halves), FR-012, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`ukit memory --user` operates on the user memory store, `ukit doctor` reports
user-layer health, and the shipped README documents the two-level template split.

## Target Files

- `src/cli/commands/memory.js` — `--user` flag on `v2` subcommands
  (list/add/get/update/forget/stats) routes to `userMemory.js` functions instead of
  `storeV2.js`; flag on a non-v2 subcommand → clear error, no write. `runMemory`
  gains a `homeDir` option (same pattern as `runDoctor`).
- `src/cli/commands/doctor.js` — `User layer:` section using the existing `homeDir`
  param: `present (<userRoot>) | config: ok|invalid|absent | playbooks: N | memory
  records: M`; absent → `User layer: not seeded (run ukit install)`.
- `templates/ukit/README.md` — document the two layers: ProjectLevel
  (`<project>/.ukit/`, refreshed by install/update) vs UserLevel (`~/.ukit/`,
  seed-once, never overwritten), precedence rules (project wins config keys and
  playbook id collisions; user wins memory record id collisions), and the CLI
  surface (`memory --user`, `playbook`).

## Progress

- 2026-09-23T12:44:38+0700 · milestone: memory --user + doctor user-layer + README · last-green: tests/cli/memoryCommand.test.js + doctorCommand.test.js + index.test.js (106 pass) · files: src/cli/commands/memory.js, src/cli/commands/doctor.js, templates/ukit/README.md, tests/cli/memoryCommand.test.js, tests/cli/doctorCommand.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `memory --user v2 add` + list | record written to `~/.ukit/storage/memory/v2/records.json`, listed by `memory --user v2 list`, absent from project store | tmp home + tmp project |
| 2 | edge (missing data) | doctor with no ~/.ukit | prints `User layer: not seeded (run ukit install)`; no throw | tmp project, empty home |
| 3 | edge (flag misuse) | `--user` on non-v2 subcommand | clear error, no write | tmp dirs |
| 4 | edge (malformed input) | doctor with malformed user config | `config: invalid` in the section; doctor continues | tmp home with bad config.json |

## Test Files

- `tests/cli/memoryCommand.test.js` — extend with `--user` cases.
- `tests/cli/doctorCommand.test.js` — extend with user-layer section cases.

## Verification Commands

```bash
yarn test tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js tests/cli/index.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `ukit memory --help` documents `--user`.
- [ ] README classification matches the manifest split exactly.
- [ ] No regression in CLI suites.

## Dependencies

- TASK-005 (`userMemory` API), TASK-004 (`inspectRuntimeConfig` `user` field for
  doctor), TASK-006 (`loadPlaybooks` for the doctor playbook count)

## Interfaces

- Consumes: `userMemory` API + `loadMergedRecords` (TASK-005); `inspectRuntimeConfig`
  `user:{exists,parseError}` (TASK-004); `loadPlaybooks` (TASK-006);
  `buildUserPaths` (TASK-001).
- Produces: `ukit memory --user …`, doctor `User layer:` section — end-user surface,
  no downstream tasks.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Split from the original TASK-008 draft. `runDoctor` already takes
`homeDir = os.homedir()` — reuse it, don't add a second home resolution. Keep
`--user` scoped to v2 subcommands; v1 `user.json` stays project-level (SPEC §3
non-goal).


## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT010
SUMMARY: `ukit memory --user [v2] <list|add|get|update|forget|stats>` routes to userMemory.js at ~/.ukit/storage/memory/v2/records.json (no project-runtime requirement, misuse on non-v2 ops errors without writing); `ukit doctor` prints an advisory `User layer:` line (present/not-seeded, config ok|invalid|absent, playbook + record counts) via its existing homeDir param; templates/ukit/README.md documents the two-level split, precedence, and CLI surface.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 covered (happy add+list, doctor not-seeded, --user misuse, malformed user config) plus bare `--user add` form and get/update/stats/forget round-trip.
FILES_CHANGED:
  - src/cli/commands/memory.js: runMemory gains homeDir option; --user flag dispatch to new runUserMemory (list/add/get/update/forget/stats); help documents --user and v2
  - src/cli/commands/doctor.js: imports buildUserPaths/loadPlaybooks/userMemoryStats; inspectRuntimeConfig now receives homeDir; advisory `User layer:` section after Checks
  - templates/ukit/README.md: "Two layers" section — project vs user level, manifest seed list, precedence rules, CLI surface
  - tests/cli/memoryCommand.test.js: homeDir fixture + `memory --user` describe (4 tests)
  - tests/cli/doctorCommand.test.js: homeDir fixture, captureDoctor homeDir override + `doctor user layer` describe (3 tests)
TESTS_ADDED:
  - tests/cli/memoryCommand.test.js: adds and lists a user-scope record without touching the project store; accepts the bare `memory --user add` form; rejects --user on a non-v2 subcommand with a clear error and no write; supports get/update/stats/forget round-trip
  - tests/cli/doctorCommand.test.js: reports "not seeded" when ~/.ukit is absent; reports present with config/playbook/memory counts; reports config: invalid for a malformed user config and continues
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js tests/cli/index.test.js
  result: 106 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/doctorCommand.test.js (41 tests) 899ms
    Test Files  3 passed (3)
    Tests  106 passed (106)
ISSUES: none — RED confirmed first (6 new tests failing: "Unknown memory subcommand: --user" / missing User layer line); worktree has no node_modules, ran vitest via ../../node_modules/.bin/vitest
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```
---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — unverified, see NOTES)
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js tests/cli/index.test.js
  result: 106 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — happy add+list (incl. project-store-untouched), doctor not-seeded, --user misuse with no-write assertion, malformed user config; plus bare `--user add` and get/update/stats/forget round-trip
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-010.md — Executor Report has no explicit RED_OUTPUT field; RED evidence is described in ISSUES ("Unknown memory subcommand: --user" / missing User layer line) rather than pasted output. Acceptable here, but future reports should paste the failing output.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor self-reports devin/swe-2, identical to reviewer model — same-model gateway, flagged per orchestrator instruction (not refused); human should confirm executor model before merge. Code verified correct: --user dispatch is position-independent, skips project-runtime requirement, misuse errors before any write; doctor section is advisory-only and tolerant of missing dirs (loadPlaybooks/readRecordStore ENOENT-safe).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
