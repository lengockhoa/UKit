# TASK-008 — `ukit playbook` command

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 6 surface)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011 (playbook half), §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`ukit playbook list|show` — the user-facing surface for the playbook layer:
list shows every resolved playbook with its source level; show prints the resolved
body.

## Target Files

- `src/cli/commands/playbook.js` — (new) `runPlaybook({projectRoot, argv, homeDir})`:
  `list` → `id | source | lanes` rows from `listPlaybooks`; `show <id>` →
  `source: <level>` line + resolved body; unknown id → exit 1 with
  `Unknown playbook: <id>`; `--help` text; empty state prints
  `No playbooks found (built-ins: bug-fix, issue-implementation)`.
- `src/cli/index.js` — dispatch `playbook` command + help entry.
- `tests/cli/playbookCommand.test.js` — (new) the tests below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `playbook list` | shows builtin + user rows with `source` column (`builtin`/`user`) | tmp home with `playbooks/bug-fix.md` |
| 2 | happy | `playbook show bug-fix` | prints `source: user` + user body when user file exists; `source: builtin` + builtin body otherwise | tmp home fixture |
| 3 | edge (bad input) | `playbook show` unknown id | exit 1, `Unknown playbook: <id>` | tmp dirs |
| 4 | edge (missing data) | no playbook dirs | `list` prints the empty-state line naming the two builtins | tmp dirs, no playbooks |

## Test Files

- `tests/cli/playbookCommand.test.js` — (new).

## Verification Commands

```bash
yarn test tests/cli/playbookCommand.test.js tests/cli/index.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `ukit playbook --help` documents list/show.
- [ ] No regression in CLI suites.

## Dependencies

- TASK-006 (`listPlaybooks`/`resolvePlaybook`)

## Interfaces

- Consumes: `listPlaybooks({projectRoot,homeDir}={})`, `resolvePlaybook(name,
  {projectRoot,homeDir}={})` (TASK-006); `buildUserPaths` (TASK-001).
- Produces: `ukit playbook list|show` CLI surface — no downstream tasks.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Split from the original TASK-008 draft (validator counted 8 target files). The
`memory --user` + doctor + README surface moved to TASK-010.

---
