# TASK-010 — memory --user flag + doctor section + README classification

- Status: `ready`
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

---
