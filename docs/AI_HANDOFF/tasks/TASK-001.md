# TASK-001 — Audit: CLI entry + commands

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003, FR-006; §6 row TASK-001
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the CLI surface — `bin/ukit` watchdog/entry, `src/cli/index.js` dispatch,
`src/cli/adapters.js`, and all 13 `src/cli/commands/*.js` — for crash/hang paths,
wrong exit codes, swallowed errors, bad arg handling, and dead code; fix real defects
with regression tests.

## Target Files

- `bin/ukit`, `src/cli/index.js`, `src/cli/adapters.js`, `src/cli/commands/*.js` — audit scope; edit only files with confirmed defects (progress entries list each file touched; files outside this list need a `drift:` reason)

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `runCli` with no args prints help/usage and exits 0 | exit code 0, usage text on stdout/stderr | `ukit` bare invocation |
| 2 | edge (malformed input) | unknown command `ukit frobnicate` → error message + non-zero exit, no stack-less silent exit | non-zero exit, `[UKit]`-prefixed message | argv `['frobnicate']` |
| 3 | edge (boundary/hang) | no `process.exit`/deadline timer armed at import time in `src/cli/**` (BUG-C23-04 class); deadline armed only inside `bin/ukit` `main()` | static check: importing `src/cli/index.js` in a fresh node process does not exit or arm timers | `node -e "import('./src/cli/index.js')"` survives |
| 4 | edge (malformed input) | corrupt `package.json` at packageRoot → `[UKit]` error + exit 1, not unhandled exception | exit code 1, message contains parse context | packageRoot with `package.json` = `{invalid` |
| 5 | regression | one test per defect fixed during audit (name after the defect) | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/cli.test.js` — new file holding cases 2–5 (vitest auto-collects `tests/audit/`).
- Existing coverage exercised: `tests/cli/*.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/cli.test.js tests/cli/index.test.js tests/cli/adapters.test.js tests/cli/cliDeadline.test.js tests/cli/installCommand.test.js tests/cli/updateCommand.test.js tests/cli/uninstall.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js tests/cli/statusCommand.test.js tests/cli/metricsCommand.test.js tests/cli/playbookCommand.test.js tests/cli/codeCommand.test.js tests/cli/feedbackCommand.test.js tests/cli/indexTools.test.js tests/cli/install-prune.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings (defect or "clean").
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan (`tests/cli/`).
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `runCli({argv, packageRoot, projectRoot, packageVersion})` in `src/cli/index.js` — signature must remain stable; `bin/ukit` is the only caller.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Audit scope = 16 files (~3.8k lines). Known-good precedent: `bin/ukit` deadline watchdog
was the fix site for BUG-C23-04 — verify the same class isn't hiding in command modules
(e.g. top-level `setTimeout`/`process.exit` at import time). `src/cli/commands/code.js`
has opencode-steer wiring — check adapter detection edge cases.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
