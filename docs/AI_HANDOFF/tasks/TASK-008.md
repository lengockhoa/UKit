# TASK-008 — `ukit playbook` command

- Status: `done`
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

- 2026-09-23T12:25:00 · milestone: playbook CLI · last-green: vitest tests/cli/playbookCommand.test.js + tests/cli/index.test.js → 27/27 PASS; smoke `node bin/ukit playbook list|show|--help` + unknown-id exit 1 · files: src/cli/commands/playbook.js, src/cli/index.js, tests/cli/playbookCommand.test.js, tests/cli/index.test.js · drift: none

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT008
SUMMARY: Added `ukit playbook list|show` — list prints `id | source | lanes` rows from
  listPlaybooks (builtin/user/project), show prints `source: <level>` + resolved body
  via resolvePlaybook; unknown id throws `Unknown playbook: <id>` (bin exits 1);
  `--help` text; empty state prints the named-builtins line. Dispatch + help entry
  wired in src/cli/index.js.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented verbatim, plus a
  --help test and an index.test.js routing test.
FILES_CHANGED:
  - src/cli/commands/playbook.js: new runPlaybook + printPlaybookHelp
  - src/cli/index.js: playbook dispatch + help entry
  - tests/cli/playbookCommand.test.js: new — 6 tests
  - tests/cli/index.test.js: playbook mock + routing test
TESTS_ADDED:
  - tests/cli/playbookCommand.test.js: list builtin+user rows; show user body;
    show builtin body; unknown id throws; empty state; --help
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/cli/playbookCommand.test.js tests/cli/index.test.js
  result: 27 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/index.test.js (21 tests) 7ms
    Test Files  2 passed (2)
         Tests  27 passed (27)
  RED: confirmed — suite failed at import (playbook.js missing) before implementation.
  Smoke: `node bin/ukit playbook --help|list|show bug-fix|show nope` — help text,
  user/builtin rows, `source: user` + body, `Unknown playbook: nope` exit=1.
ISSUES: none — note: `runPlaybook` accepts an optional `builtins` injection so the
  empty-state branch (unreachable with shipped builtins) is testable.
HANDOFF_TO_REVIEWER: yes — handoff pipeline, STATUS DONE.
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:ExecT008)
VERIFICATION_RERUN:
  command: yarn test tests/cli/playbookCommand.test.js tests/cli/index.test.js
  result: 27 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 4 required cases + --help + index routing test
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-008.md — RED evidence is a bare claim ("suite failed at import"); no pasted failing output. Structurally guaranteed for a new-file task, so accepted.
    - file: src/cli/commands/playbook.js:15 — `builtins` injection exists only to test the empty-state branch (unreachable with shipped builtins); acceptable since it mirrors the existing `builtins` param on listPlaybooks/resolvePlaybook (src/core/userPlaybooks.js:126,156).
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor model unverified — reviewer and executor both report devin/swe-2 (same-model gateway); flagged per pipeline instruction, not refused. Human, please confirm model isolation before merge.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
