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

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (single-model host OVERRIDE per PLAN.md — executor==reviewer expected; model-match refusal waived, separation via independent subagent + fresh rerun)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/cli/cliDeadline.test.js; yarn vitest run tests/audit/cli.test.js
  result: 6/6 pass; 14/14 pass (main repo rerun)
TEST_PLAN_COVERAGE: all-followed — 3 resolver unit cases (default/env-override/update-budget) + spawned watchdog-on-update case; real assertions on exact ms values and named stderr; pre-existing status-wedge case correctly updated to the named message.
FINDINGS:
  critical:
    - none
  important:
    - docs/AI_HANDOFF/tasks/TASK-006.md (Executor Report) — RED_OUTPUT field missing entirely; RULES.md:185 and PLAN.md:71 require pasted pre-fix failing output, not a narrative. Re-run the new tests against pre-fix code (checkout 3030b5e for bin/ukit) — resolver import fails MODULE_NOT_FOUND and case-4 assertion fails on the old message — and paste the real failure output into the report.
    - src/cli/deadline.js:16 — UPDATE_CLI_DEADLINE_MS duplicates NPM_INSTALL_TIMEOUT_MS (src/core/update.js:26) with no parity guard; bumping one but not the other reintroduces the killed-mid-`npm install` bug this task fixes. Add one assertion in tests/cli/cliDeadline.test.js importing { NPM_INSTALL_TIMEOUT_MS } from '../../src/core/update.js': expect(resolveCliDeadlineMs(['update'])).toBe(NPM_INSTALL_TIMEOUT_MS). deadline.js itself correctly stays dependency-free.
  minor:
    - tests/cli/cliDeadline.test.js:97 — the wedge stub's setInterval(60_000) is redundant (the bin/ukit watchdog timer is not unref'd, so the loop already stays alive); harmless, but a one-line comment noting intent avoids a future "why is this here" pass.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Behavior is correct — bin/ukit now delegates to a dependency-free resolver, `update` gets the 10-min budget, env precedence preserved, diagnostic names the subcommand, audit stub fixture kept in sync. Only the missing RED_OUTPUT evidence plus the one-line parity assertion block approval. INDEX.md row left to the orchestrator (concurrent reviewers would race on the shared file).

- 2026-09-26T00:00:09+0700 · milestone: fix round 1 — parity guard + RED_OUTPUT reconstruction · last-green: tests/cli/cliDeadline.test.js 7/7 pass; tests/audit/cli.test.js 14/14 pass; parity test verified to fail when UPDATE_CLI_DEADLINE_MS drifted to 9min · files: tests/cli/cliDeadline.test.js, docs/AI_HANDOFF/tasks/TASK-006.md · drift: TASK-006.md — fix-round report + progress entry per handoff protocol

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (Fix006)
SUMMARY: Both important findings fixed. (1) RED_OUTPUT reconstructed: restored bin/ukit from pre-fix commit 3030b5e and removed src/cli/deadline.js, then ran the new test file — 5/6 tests fail exactly as predicted (3× MODULE_NOT_FOUND-class "Failed to load url", 2× message assertions on the old generic text). Note: a first reconstruction pass without touching the main repo saw resolver tests *pass* — vite-node falls back to resolving unresolvable relative ids against the project root, and ../../src from the worktree root escapes into the main repo where deadline.js is now committed; the file had to be absent from BOTH trees to reproduce the historical MODULE_NOT_FOUND. (2) Parity guard added: tests/cli/cliDeadline.test.js asserts resolveCliDeadlineMs(['update']) === NPM_INSTALL_TIMEOUT_MS (imported from src/core/update.js); verified the test actually fails when the mirrored constant drifts (9min → fail, restored → pass).
TEST_PLAN_FOLLOWED: task §Test Cases + reviewer finding — parity assertion added as a 4th resolver case.
RED_OUTPUT (reconstructed, honest — pre-fix code at 3030b5e for bin/ukit, src/cli/deadline.js absent from both worktree and main-repo root-fallback path):
  command: ../../node_modules/.bin/vitest run tests/cli/cliDeadline.test.js
  result: 5 failed / 1 passed (6)
  output_excerpt: |
    × resolveCliDeadlineMs (C79-07) > case 1: a plain subcommand gets the 120s default 6ms
    → Failed to load url ../../src/cli/deadline.js (resolved id: ../../src/cli/deadline.js) in .worktrees/fix-006/tests/cli/cliDeadline.test.js. Does the file exist?
    × resolveCliDeadlineMs (C79-07) > case 2: `update` gets a 10-minute budget matching npm install 2ms
    × resolveCliDeadlineMs (C79-07) > case 3: UKIT_CLI_DEADLINE_MS still wins over the update budget 3ms
    × runCli deadline (BUG-C23-14) > exits bounded with a message when the filesystem wedges 414ms
    × runCli deadline (BUG-C23-14) > case 4: watchdog names the subcommand when `update` wedges 388ms
    FAIL ... > case 1: ... Error: Failed to load url ../../src/cli/deadline.js ... Does the file exist? (vite loadAndTransform)
    FAIL ... > exits bounded ... AssertionError: expected '[UKit] timed out after 300ms — likely…' to contain ''ukit status' timed out after 300ms' (tests/cli/cliDeadline.test.js:94)
    FAIL ... > case 4 ... AssertionError: expected '[UKit] timed out after 300ms — likely…' to contain ''ukit update' timed out after 300ms' (tests/cli/cliDeadline.test.js:134)
    Test Files 1 failed (1) · Tests 5 failed | 1 passed (6)
FILES_CHANGED:
  - tests/cli/cliDeadline.test.js: +10 lines — 'parity: `update` deadline never under-budgets the npm install timeout' test importing { NPM_INSTALL_TIMEOUT_MS } from '../../src/core/update.js' (node-builtins only, no side effects); inline comment on the wedge-stub setInterval noting it mirrors a real wedged mount's stall shape (minor finding)
TESTS_ADDED:
  - tests/cli/cliDeadline.test.js: 'parity: `update` deadline never under-budgets the npm install timeout'
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/cli/cliDeadline.test.js
  result: 7 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/cliDeadline.test.js (7 tests) 898ms
      ✓ runCli deadline (BUG-C23-14) > exits bounded with a message when the filesystem wedges 405ms
      ✓ runCli deadline (BUG-C23-14) > case 4: watchdog names the subcommand when `update` wedges 390ms
    Test Files  1 passed (1) · Tests 7 passed (7)
  command: ../../node_modules/.bin/vitest run tests/audit/cli.test.js
  result: 14 pass / 0 fail (watchdog regression included)
  drift-check: UPDATE_CLI_DEADLINE_MS temporarily set to 9*60*1000 → parity test FAILED (AssertionError at test:76) → constant restored via git checkout → suite green again
ISSUES: RED_OUTPUT is reconstructed, not replayed-from-recording — marked as such above. The vite-node project-root fallback quirk (relative id resolves against main-repo root when worktree copy is missing) is worth noting for future RED reconstructions in this worktree layout.
HANDOFF_TO_REVIEWER: yes — both important findings addressed; awaiting re-review.
NEXT: ready for review

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (single-model host OVERRIDE per PLAN.md — executor==reviewer expected; separation via independent subagent + fresh rerun)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/cli/cliDeadline.test.js; yarn vitest run tests/audit/cli.test.js
  result: 7/7 pass; 14/14 pass (main repo rerun)
TEST_PLAN_COVERAGE: all-followed — 3 resolver cases + parity guard + spawned watchdog-on-update case; real assertions on exact ms and named stderr.
FINDINGS:
  critical:
    - none
  important:
    - none — prior findings resolved: RED_OUTPUT now pasted (real MODULE_NOT_FOUND + two named-message AssertionErrors, honestly marked reconstructed); parity test asserts resolveCliDeadlineMs(['update']) === NPM_INSTALL_TIMEOUT_MS (src/core/update.js:26) and executor demonstrated it fails on drift.
  minor:
    - none — wedge-stub setInterval now carries an intent comment per prior minor.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Diff rechecked against 3030b5e — deadline.js stays dependency-free, env precedence preserved, diagnostic names the subcommand. INDEX.md row left to the orchestrator (concurrent reviewers would race on the shared file).

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
