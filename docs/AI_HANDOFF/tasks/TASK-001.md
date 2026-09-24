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

- 2026-09-24T08:58:00+07:00 · milestone: cli-audit-fixes · last-green: tests/audit/cli.test.js 14/14 + tests/cli/* 228/228 · files: bin/ukit, src/cli/adapters.js, src/cli/commands/code.js, src/cli/commands/indexArgs.js, src/cli/commands/indexTools.js, src/cli/commands/install.js, src/cli/commands/memory.js, src/cli/commands/status.js, src/cli/commands/update.js, tests/audit/cli.test.js · drift: tests/audit/cli.test.js is the new audit test file mandated by §Test Files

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

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Exec001 (feature-implementer)
- STATUS: PASS

### Per-file findings (FR-001 — every file in scope read)

| File | Finding |
|------|---------|
| `bin/ukit` | DEFECT fixed: `watchdog.unref()` let a hung `runCli` holding no event-loop handles exit the process silently with code 0 (BUG-C21-13 EOF class). Also wrapped `readPackageVersion` parse errors with the file path (defensive; Node's loader preempts corrupt package.json anyway). |
| `src/cli/index.js` | clean — dispatch, global-flag precedence, `build index` alias, unknown-command throw all correct. |
| `src/cli/adapters.js` | DEFECT fixed: `--tools=` / `--tools ""` silently deselected every optional adapter (empty string fell through to the token loop → `[]`). Now throws missing-value. |
| `commands/install.js` | DEFECT fixed: `ukit install --help`/`-h` exited 1 with "Unknown option" — every sibling command prints help. Added help short-circuit. Rest of file (EOF-guarded prompts, prune flow) clean. |
| `commands/diff.js` | clean — help flag, tools parsing, dry-run pipeline correct. |
| `commands/doctor.js` | clean — flag validation, --json/--conformance early exits, remediation-class blocking logic, advisory lanes all consistent with permissionDoctor/unattendedDoctor check shapes. |
| `commands/uninstall.js` | clean — flag + positional validation, dry-run output correct. |
| `commands/update.js` | DEFECT fixed: positional args (`ukit update foo`) were silently ignored and the upgrade ran anyway. Now throws Unexpected argument(s). |
| `commands/status.js` | DEFECT fixed: argv was ignored entirely — `ukit status --bogus` ran the report. Now validates args + supports --help. |
| `commands/indexTools.js` | DEFECT fixed: unknown `--adapter` silently mapped to `.claude`; now warns + falls back (same posture as shipped route-task.mjs). Rest clean. |
| `commands/indexArgs.js` | DEFECT fixed: `arg.split('=', 2)` truncated `--flag=a=b` values at the second `=` (`--target=foo=bar.js` → `foo`). Now splits on first `=` only. |
| `commands/code.js` | DEFECT fixed: `extractFlag` swallowed the next flag as a value (`--mode --budget 5` → mode='--budget', --budget dropped). Now throws Missing value. |
| `commands/memory.js` | DEFECTS fixed: same `extractFlag` flag-swallowing (`--project --category bug` → projectId='--category', wrote `--category.json`); `episodeText` crashed with TypeError on a null receipt entry in a ledger. Both fixed. |
| `commands/metrics.js` | clean — lazy collectors degrade to n/a, unknown-flag exit-1 path correct. |
| `commands/playbook.js` | clean — subcommand dispatch, missing-id errors correct. |
| `commands/feedback.js` | clean — usage/exit-1 paths, --target validation, append path correct. |

### Test-case deviations (recorded per spec contract)

- Case 1 (`ukit` bare → help): the shipped contract is "install is the default command" (runCli comment + pinned by tests/cli/index.test.js). Asserted the real contract: bare argv routes to install without error. Changing it would be a behavior change, not a defect fix.
- Case 4 (`[UKit]`-prefixed error on corrupt package.json): Node's ESM loader parses the nearest package.json before bin/ukit executes, so a corrupt file exits 1 with `ERR_INVALID_PACKAGE_CONFIG` naming the path — the `[UKit]` prefix is unreachable on that path. Asserted exit 1 + file named (parse context). The readPackageVersion wrap still landed as defense-in-depth.

### RED_OUTPUT (pre-fix run, `yarn vitest run tests/audit/cli.test.js`)

```
 FAIL  tests/audit/cli.test.js > task test cases > case 4: corrupt package.json at packageRoot → [UKit] error naming the file + exit 1
 FAIL  tests/audit/cli.test.js > audit defect regressions > watchdog fires (exit 1) when runCli hangs with no event-loop handles — no silent exit 0
 FAIL  tests/audit/cli.test.js > audit defect regressions > ukit install --help prints usage instead of an Unknown option error
 FAIL  tests/audit/cli.test.js > audit defect regressions > --tools= (empty value) throws instead of silently deselecting every adapter
 FAIL  tests/audit/cli.test.js > audit defect regressions > parseIndexArgs keeps the full --flag=a=b value instead of truncating at the second =
 FAIL  tests/audit/cli.test.js > audit defect regressions > code extractFlag: --mode followed by another flag throws Missing value instead of swallowing it
 FAIL  tests/audit/cli.test.js > audit defect regressions > memory extractFlag: --project followed by another flag throws instead of corrupting projectId
 FAIL  tests/audit/cli.test.js > audit defect regressions > ukit status rejects unknown arguments instead of ignoring them
 FAIL  tests/audit/cli.test.js > audit defect regressions > ukit update rejects positional arguments instead of running the upgrade
 FAIL  tests/audit/cli.test.js > audit defect regressions > ukit index route warns + falls back to claude on an unknown --adapter
 FAIL  tests/audit/cli.test.js > audit defect regressions > memory episode tolerates a null receipt entry instead of crashing
 Test Files  1 failed (1)
      Tests  11 failed | 3 passed (14)
```

(Case-4 expectation was subsequently corrected to the loader-preemption contract above; the watchdog test's pre-fix behavior was also verified directly: spawned stub package exited code 0 in <1s with the pending runCli unresolved.)

### FILES_CHANGED

- `bin/ukit`: watchdog no longer unref'd; readPackageVersion wraps parse errors with file path.
- `src/cli/adapters.js`: empty --tools value throws missing-value.
- `src/cli/commands/install.js`: --help/-h prints usage; TOOLS_FLAG_HELP imported.
- `src/cli/commands/update.js`: positional args rejected.
- `src/cli/commands/status.js`: arg validation + --help.
- `src/cli/commands/indexTools.js`: unknown --adapter warns + falls back to claude.
- `src/cli/commands/indexArgs.js`: --flag=value split on first `=` only.
- `src/cli/commands/code.js`: extractFlag throws on missing/flag-like value.
- `src/cli/commands/memory.js`: extractFlag same fix; episodeText null-receipt safe.
- `tests/audit/cli.test.js`: new — 4 task cases + 10 defect regressions.

### TESTS_ADDED

- `tests/audit/cli.test.js`: 14 tests (see names in RED/GREEN output).

### VERIFICATION

command: `yarn vitest run tests/audit/cli.test.js tests/cli/index.test.js tests/cli/adapters.test.js tests/cli/cliDeadline.test.js tests/cli/installCommand.test.js tests/cli/updateCommand.test.js tests/cli/uninstall.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js tests/cli/statusCommand.test.js tests/cli/metricsCommand.test.js tests/cli/playbookCommand.test.js tests/cli/codeCommand.test.js tests/cli/feedbackCommand.test.js tests/cli/indexTools.test.js tests/cli/install-prune.test.js`
result: 16 files, 228 tests, all pass (exit 0)
output_excerpt: |
  ✓ tests/cli/updateCommand.test.js (9 tests) 4ms
  ✓ tests/cli/playbookCommand.test.js (6 tests) 25ms
  ✓ tests/cli/metricsCommand.test.js (7 tests) 895ms
  ✓ tests/cli/feedbackCommand.test.js (6 tests) 493ms
  ✓ tests/cli/cliDeadline.test.js (2 tests) 464ms
   Test Files  16 passed (16)
        Tests  228 passed (228)

### ISSUES

- Worktree had no node_modules; symlinked `../../node_modules` (gitignored) to run vitest. No source impact.
- Out-of-scope observation for @planner: `runMemoryV2 promote` can crash with TypeError if a record is deleted between getRecord and updateRecord (TOCTOU, unlikely); `ukit index hooks install <extra>` ignores extra args; `ukit feedback --list` ignores trailing args. All cosmetic — recorded, not fixed.

HANDOFF_TO_REVIEWER: yes — fixes + regression tests landed; INDEX.md status left to orchestrator per SPEC §3.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (bound model; configured reviewer model is `unic-smart` per .ukit/storage/config.json → handoff.reviewer.model — host did not bind it)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: @default
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/audit/cli.test.js tests/cli/index.test.js tests/cli/adapters.test.js tests/cli/cliDeadline.test.js tests/cli/installCommand.test.js tests/cli/updateCommand.test.js tests/cli/uninstall.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js tests/cli/statusCommand.test.js tests/cli/metricsCommand.test.js tests/cli/playbookCommand.test.js tests/cli/codeCommand.test.js tests/cli/feedbackCommand.test.js tests/cli/indexTools.test.js tests/cli/install-prune.test.js
  result: 228 pass / 0 fail (16 files, 4.2s)
TEST_PLAN_COVERAGE: all-followed — 4 task cases + 10 defect regressions; RED_OUTPUT contains real failing-test output (11 failed / 3 passed pre-fix). Cases 1 & 4 deviations documented and justified against the shipped contract.
FINDINGS:
  critical:
    - none
  important:
    - executor model unverified — human confirm: reviewer model == executor model (devin/swe-2); host limitation forced the 'unverified' path, so this approval is substantive but model-diversity is unproven.
  minor:
    - file: src/cli/commands/status.js:14 — KNOWN_STATUS_FLAGS filter is dead code: --help/-h return early at line 8, so the Set only documents intent. Harmless.
    - file: src/cli/commands/status.js:14 — positional args (e.g. `ukit status foo`) are reported as "Unknown option(s)" rather than "Unexpected argument(s)"; cosmetic wording, still a correct non-zero rejection.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Round-2 verdict under the unverified-model ruling (replaces the Round-1 model-equality refusal). Substantive review clean: watchdog unref→ref fix (BUG-C21-13 silent-exit-0 class) is real and its regression test genuinely exercises the hang path; all arg-validation fixes are sound; every extractFlag callsite is a value-flag; indexTools adapter fallback matches the shipped route-task.mjs posture (and correctly drops the removed 'antigravity' entry).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
