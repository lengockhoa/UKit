# TASK-006 — bin/ukit: per-subcommand watchdog budget for `update` (C79-07)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

The CLI watchdog kills `ukit update` at 120s mid-`npm install -g` whose own budget is 10 minutes — producing a false "wedged filesystem" diagnostic plus an orphaned npm child racing the global package dir. Give the watchdog a per-subcommand default and make the timeout message name the command.

## Target Files

- `bin/ukit:18-32` — deadline resolution: `UKIT_CLI_DEADLINE_MS` env wins; else `argv[0]==='update'` → `NPM_INSTALL_TIMEOUT_MS`-aligned 10 min; else 120s. Timeout message becomes `[UKit] 'ukit <cmd>' timed out after <ms>ms — likely wedged filesystem or slow network; retry`.
- `tests/cli/cliDeadline.test.js` — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | plain command default | deadline resolves 120_000 | `argv=['status']`, no env |
| 2 | regression | `update` subcommand default | deadline resolves 600_000 (10 min) | `argv=['update']`, no env |
| 3 | edge (env override) | `UKIT_CLI_DEADLINE_MS=5000` + update | deadline resolves 5000 — env still wins | env set |
| 4 | edge (message) | watchdog fires on update | stderr names `'ukit update'`, not generic wedge text alone | simulated timeout / extracted resolver test |

## Test Files

- `tests/cli/cliDeadline.test.js` — all cases (file exists; likely already tests resolveCliDeadlineMs — extend).

## Verification Commands

```bash
yarn vitest run tests/cli/cliDeadline.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `ukit update` gets the 10-minute budget matching `NPM_INSTALL_TIMEOUT_MS`.
- [ ] Env override precedence preserved.
- [ ] Timeout diagnostic names the subcommand.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `NPM_INSTALL_TIMEOUT_MS` (=10 min) concept from `src/core/update.js:26` — duplicate the constant inline in bin/ukit (it cannot import src lazily before runCli) OR import; executor picks the lighter correct option, record in report.
- Produces: `resolveCliDeadlineMs(argv)` — signature gains argv/subcommand awareness; watchdog behavior otherwise identical (ref'd timer, cleared in finally).

---

## Discussion

(chưa có comment)

- 2026-09-25T22:43:10 · milestone: per-subcommand watchdog deadline for ukit update · last-green: tests/cli/cliDeadline.test.js 6/6 pass; tests/audit/cli.test.js 14/14 pass · files: bin/ukit, src/cli/deadline.js, tests/cli/cliDeadline.test.js, tests/audit/cli.test.js · drift: tests/audit/cli.test.js — stub-package fixture must copy the new src/cli/deadline.js or every spawned bin/ukit dies MODULE_NOT_FOUND

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec006-2
SUMMARY: Extracted the CLI watchdog deadline into src/cli/deadline.js (dependency-free): UKIT_CLI_DEADLINE_MS env wins, then `update` gets 600_000ms (mirrors NPM_INSTALL_TIMEOUT_MS), else 120_000ms. Timeout stderr now names the command: `[UKit] 'ukit <cmd>' timed out after <ms>ms — likely wedged filesystem or slow network; retry`.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented (3 resolver unit cases + 1 spawned watchdog-on-update case).
FILES_CHANGED:
  - bin/ukit: imports resolveCliDeadlineMs(argv); watchdog message names 'ukit <argv>' (label = argv joined, 'install' when bare)
  - src/cli/deadline.js: NEW — DEFAULT_CLI_DEADLINE_MS=120s, UPDATE_CLI_DEADLINE_MS=600s (duplicated inline per task Interfaces note; import rejected because audit fixtures lift bin/ukit into stub packages carrying only src/cli/*), resolveCliDeadlineMs(argv)
  - tests/cli/cliDeadline.test.js: resolver describe (cases 1-3) + watchdog-on-update spawn case (case 4, wedges package.json read); status-case assertion updated to named message
  - tests/audit/cli.test.js: makeStubPackage also copies src/cli/deadline.js into stub roots (required for the copied bin/ukit to resolve its new import)
TESTS_ADDED:
  - tests/cli/cliDeadline.test.js: 'case 1: a plain subcommand gets the 120s default', 'case 2: `update` gets a 10-minute budget matching npm install', 'case 3: UKIT_CLI_DEADLINE_MS still wins over the update budget', 'case 4: watchdog names the subcommand when `update` wedges'
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/cli/cliDeadline.test.js
  result: 6 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/cliDeadline.test.js (6 tests) 873ms
       ✓ runCli deadline (BUG-C23-14) > exits bounded with a message when the filesystem wedges 393ms
       ✓ runCli deadline (BUG-C23-14) > case 4: watchdog names the subcommand when `update` wedges 389ms
     Test Files  1 passed (1) · Tests 6 passed (6)
  command: ../../node_modules/.bin/vitest run tests/audit/cli.test.js
  result: 14 pass / 0 fail (watchdog regression included)
ISSUES: 6 pre-existing failures in tests/cli/memoryCommand.test.js + memoryScopeBinding.test.js — identical failures reproduced on the main worktree without this change; unrelated to the deadline. Case-4 fixture note: a fake-npm-PATH wedge was tried first but spawnSync blocks the loop and sleeps past bail; wedging the package.json read fires the watchdog deterministically with the same observable contract.
HANDOFF_TO_REVIEWER: yes — task requires reviewer verdict per acceptance criteria.
NEXT: ready for review
