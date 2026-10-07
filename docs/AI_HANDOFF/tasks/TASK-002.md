# TASK-002 — hook-chain-runner.mjs: launch .sh via resolver + win32-only `spawn-unavailable` degrade with visible warning

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-002 row), §3 (Runner), §4, §5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1, §2, §5 FR-003, FR-004, FR-005, §6 Security, §7, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix the Windows lockout at its source: non-`.mjs` steps launch through `resolveHookCommand`
(absolute bash on win32, direct on POSIX). ONLY when the resolver substituted the bash launcher
(`viaBash === true`, i.e. win32 + `.sh`) and that launcher was not found / never started, the step
is classified `spawn-unavailable` (code 0, chain continues, warning on stderr + `systemMessage`)
instead of denying the whole chain. POSIX behaviour — including every spawn error — and every other
failure keep their current fail-closed behaviour exactly.

## Target Files

- `template_project/.claude/ukit/runtime/hook-chain-runner.mjs`:
  - import `{ runHookProcess, resolveHookCommand, SPAWN_UNAVAILABLE_CODES }` from `./hook-process.mjs` (:9).
  - taxonomy comment block (:81-90): add `//   'spawn-unavailable' — win32 bash launcher not found or could not start the .sh script (no process ran); warned, never blocks`.
  - `.sh` branch (:320-333): `const { command, args, viaBash } = resolveHookCommand(scriptPath);`; when `command === null` do NOT call `runHookProcess` — synthesize the launch-failure result (cause `bash.exe not found`); otherwise `runHookProcess({ command, args, … })`.
  - after the step result (:334-358): classify per SPEC FR-004 — `spawn-unavailable` iff `viaBash && (command === null || (result.spawnFailed === true && SPAWN_UNAVAILABLE_CODES.has(result.errorCode))) && fs.existsSync(scriptPath) && scriptName !== 'block-dangerous.sh'`; push `{ scriptName, code: 0, stdout: '', stderr: <warning>, failureKind: 'spawn-unavailable', killed: false, elapsedMs }`; no break. `viaBash === false` → the existing path, untouched (spawn error = `error`, code 1, FAIL_CLOSED break → exit 2). `command === null` but not qualifying → `{ code: 1, failureKind: 'error', killed: false, stdout: '', stderr: 'UKit hook <name> could not be launched: bash.exe not found\n' }`.
  - warning builder `spawnUnavailableWarning(scriptName, cause)` with the exact SPEC FR-004 template and the single Windows `fixText` (no non-win32 variant).
  - `--emit-verdict` (:580-676): collect `warnings`; write to stderr once; inject `systemMessage` into the decision-owner JSON; when exiting 0 with nothing else on stdout write `JSON.stringify({ systemMessage })`; never replay `last.stderr` again when `last.failureKind === 'spawn-unavailable'`; `lastFailedToVerdict` and `skippedFailClosed` unchanged (spawn-unavailable is not in them).
- `tests/hooks/hookChainSpawnUnavailable.test.js` (new) — tests below.

Post copy-back sync (orchestrator, gitignored installed twin — `cp` then `cmp`):
`.claude/ukit/runtime/hook-chain-runner.mjs` (TASK-001's `.claude/ukit/runtime/hook-process.mjs` must already be synced).

## Progress

- 2026-10-07T12:36:00 · milestone: RED tests written · last-green: none · files: tests/hooks/hookChainSpawnUnavailable.test.js · drift: none
- 2026-10-07T12:37:00 · milestone: runner GREEN + verification · last-green: 9 suites / 67 tests pass · files: template_project/.claude/ukit/runtime/hook-chain-runner.mjs, tests/hooks/hookChainSpawnUnavailable.test.js, docs/AI_HANDOFF/tasks/TASK-002.md · drift: task file holds Progress/Report (required by protocol)

## Test Cases (REQUIRED — TDD)

All tests spawn the real runner (`node template_project/.claude/ukit/runtime/hook-chain-runner.mjs`)
like `tests/hooks/hookChainFailureSurface.test.js`. Scripts live in `<tmp>/.claude/hooks/` so
`projectRoot = <tmp>`. "WIN" = env `UKIT_HOOK_SHELL_PLATFORM=win32`; "NOBASH" =
`UKIT_BASH_BIN=/nonexistent/bash.exe`; "REALBASH" = `UKIT_BASH_BIN=<output of command -v bash>`.
Extension-less executable steps (e.g. `late-block`) are non-`.sh`, so under WIN they are spawned
directly (`viaBash:false`) and still run — `realBlock` (runner :406-409) and decision ownership
(:592-594) are name-independent.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (happy, RED today) | `win32: missing bash no longer denies the Edit chain` | WIN+NOBASH, `--emit-verdict '{}'` → `status 0` (today: 2); stderr contains `UKit WARNING: hook protect-files.sh could not be launched (ENOENT)`, same for `stale-spec-guard.sh` and `context-hardcap-gate.sh` — each exactly once (third gate attempted ⇒ chain continued) — and `fail-closed gate NOT enforced`; `JSON.parse(stdout).systemMessage` contains all three names | chain: `protect-files.sh`, `stale-spec-guard.sh`, `context-hardcap-gate.sh` (exec, `exit 0`) |
| 2 | unit (bridge mode) | `results[] carries spawn-unavailable entries` | same as #1 without `--emit-verdict` → `results.length === 3`; `results[0]` matches `{ scriptName: 'protect-files.sh', code: 0, failureKind: 'spawn-unavailable', killed: false, stdout: '' }` | as #1 |
| 3 | integration (win32 + real bash) | `win32 launches .sh through bash and keeps the gate's real verdict` | WIN+REALBASH → `status 2`, stderr contains `denied by gate`, no `UKit WARNING` | `stale-spec-guard.sh` mode `0o644` body: `HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"; [ -f "$HOOK_DIR/marker" ] && { echo "denied by gate" >&2; exit 2; }; exit 0` + `marker` file beside it |
| 4 | edge (permission — launcher not executable) | `win32: non-executable launcher degrades with EACCES` | WIN + `UKIT_BASH_BIN=<tmp>/fake-bash.exe` (regular file, mode `0o644`) → `status 0`; stderr contains `protect-files.sh could not be launched (EACCES)`, `Git for Windows`, `UKIT_BASH_BIN` | chain: `protect-files.sh` (exec) |
| 5 | regression (POSIX, BLOCKING review finding) | `POSIX: non-executable fail-closed gate still exits 2` | NO platform override → `status 2`; stderr matches `/could not produce a verdict\|broke before/`; stderr does NOT contain `UKit WARNING`; bridge-mode `results[0].failureKind === 'error'`, `code === 1` | `protect-files.sh` mode `0o644` (exists, EACCES), then `stale-spec-guard.sh` exec `exit 0` |
| 6 | edge (missing file — unchanged) | `win32: a gate file missing from disk stays fail-closed` | WIN+NOBASH, `'/nonexistent/protect-files.sh'` → `status 2`; bridge-mode entry `failureKind === 'error'` | none |
| 7 | edge (security) | `win32: block-dangerous.sh launch failure stays fail-closed` | WIN+NOBASH, existing `block-dangerous.sh` → `status 2`; bridge-mode `failureKind === 'error'` | exec file |
| 8 | edge (later real block wins) | `a real exit 2 after an unavailable gate still blocks with its own reason` | WIN+NOBASH → `status 2`; stderr contains `blocked-reason` | `protect-files.sh` (exec), then extension-less exec `late-block`: `echo blocked-reason >&2; exit 2` |
| 9 | regression (stays closed) | `timeout and real exit 1 on a fail-closed gate still exit 2` | POSIX: `context-hardcap-gate.sh` `sleep 30` with `:1` → `status 2`; `protect-files.sh` `exit 1` → `status 2` | exec scripts |
| 10 | edge (decision owner) | `decision JSON keeps its verdict and gains systemMessage` | WIN+NOBASH → `status 0`; `JSON.parse(stdout).hookSpecificOutput.permissionDecision === 'deny'` and `.systemMessage` contains `protect-files.sh` | `protect-files.sh` (exec), then extension-less exec `decider` printing `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"x"}}` exit 0 |
| 11 | edge (plain context stdout) | `plain-text context is not rewritten into JSON` | WIN+NOBASH → `status 0`; stdout contains `context-line` and does NOT contain `systemMessage`; stderr contains the `vision-router.sh` warning with `advisory hook skipped` | extension-less exec `ctx` `echo context-line`, then `vision-router.sh` (exec) |
| 12 | unit (telemetry) | `telemetry records spawn-unavailable with truthful failClosed` | WIN+NOBASH: `<tmp>/.ukit/storage/cache/hook-latency/<session>.jsonl` chain row `outcome === 'spawn-unavailable'`, `scripts[0]` = `{ scriptName: 'protect-files.sh', failureKind: 'spawn-unavailable', failClosed: true, code: 0, killed: false }`; a step row with `hook: 'protect-files.sh'`, `outcome: 'spawn-unavailable'` | payload with `session_id`; chain as #1 |
| 13 | unit (taxonomy) | `taxonomy block declares spawn-unavailable` | runner source matched with the same regex as `hookChainFailureSurface.test.js` contains `'spawn-unavailable'` | none |
| 14 | edge (resolver null — no bash anywhere) | `win32: no bash found → spawn-unavailable without spawning` | WIN with `UKIT_BASH_BIN`, `CLAUDE_CODE_GIT_BASH_PATH`, `LOCALAPPDATA` deleted from the child env and `PATH='/nonexistent-ukit-dir'` → `status 0`; stderr contains `protect-files.sh could not be launched (bash.exe not found)`; a `bash.exe` file planted at `<tmp>/bash.exe` (the runner cwd/projectRoot) is NOT executed (it would write `<tmp>/planted-ran`; assert that file does not exist) | `protect-files.sh` (exec); `<tmp>/bash.exe` exec `touch "$(dirname "$0")/planted-ran"` |

## Test Files

- `tests/hooks/hookChainSpawnUnavailable.test.js` (new) — vitest; reuse the `writeScript`/`runRunner`
  shape of `tests/hooks/hookChainFailureSurface.test.js` (add `mode` and `env` params) and the
  hook-latency row reader from `tests/hooks/chainTelemetrySpawn.test.js`.

## Verification Commands

No lint/typecheck script exists in `package.json`; `node --check` is the syntax gate.

```bash
node --check template_project/.claude/ukit/runtime/hook-chain-runner.mjs
yarn test tests/hooks/hookChainSpawnUnavailable.test.js tests/hooks/hookChainFailureSurface.test.js tests/hooks/hookChainConsolidation.test.js tests/hooks/chainSessionEnd.test.js tests/hooks/chainTelemetrySpawn.test.js tests/hooks/chainTelemetryRowShape.test.js tests/hooks/hookChainModuleSteps.test.js tests/hooks/hookChainRunnerExit.test.js tests/core/observability/chain.test.js
```

## Acceptance Criteria

- [ ] All 14 tests pass; #1, #2, #3, #4, #10, #11, #12, #13, #14 fail (RED) against the pre-change runner; #5 passes both before AND after (POSIX unchanged).
- [ ] Existing suites listed above stay green unchanged (in particular `missing script in chain → fail-closed for gate scripts` and `runner exits 0 fail-open when session-episode.sh is absent`).
- [ ] With `viaBash === false` (every POSIX step) the step path is byte-identical in behaviour to 3.4.21: `spawn(scriptPath, [], …)`, spawn error → `error`.
- [ ] `spawn-unavailable` never appears in `lastFailedToVerdict` and never sets `skippedFailClosed`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (imports `resolveHookCommand` (with `viaBash` / nullable `command`), `SPAWN_UNAVAILABLE_CODES`, `runHookProcess` result fields `spawnFailed`/`errorCode`).

## Interfaces

- Consumes (from TASK-001, `./hook-process.mjs`):
  - `resolveHookCommand(scriptPath, { platform, env, exists }?) → { command: string|null, args: string[], viaBash: boolean }`
  - `SPAWN_UNAVAILABLE_CODES: Set<string>`
  - `runHookProcess(…) → Promise<{ code, signal, stdout, stderr, failureKind, elapsedMs, spawnFailed: boolean, errorCode: string|null }>`
- Produces (consumed by TASK-003 as a string contract; TASK-003 does not import this file):
  - results[] / telemetry `scripts[]` entry `{ scriptName, code: 0, killed: false, failureKind: 'spawn-unavailable', stdout: '', stderr: 'UKit WARNING: hook <name> could not be launched (<errno>|bash.exe not found) and was SKIPPED — <gateText>. Fix: install Git for Windows (https://git-scm.com/download/win) or set UKIT_BASH_BIN to the full path of bash.exe.\n' }`
  - chain telemetry row `outcome: 'spawn-unavailable'` when it is the first non-ok step.

---

## Discussion

### 2026-10-07 · planner · claude-opus-5-5
- Warning order: chain order; stderr gets the concatenation exactly once (put the write in one
  place after the branch selection, and skip `last.stderr` in the final `else` branch when it is
  the same warning).
- `systemMessage` value = warnings joined, `.trimEnd()`.
- Do NOT touch `FAIL_CLOSED_SCRIPTS`, budgets, `.mjs` handling, or the stdin-truncation path.
- `UKIT_HOOK_SHELL_PLATFORM` is read only by `resolveHookCommand` (TASK-001); the runner keys
  everything off `viaBash`.
- Test #4/#5 rely on POSIX EACCES for mode-`0o644` files (holds for root too: execve needs an x bit).

### 2026-10-07 · planner · claude-opus-5-5 — task-budget dismissal
- Validator `VERDICT: needs_breakdown` (14 test cases > maxTestCases) dismissed: all cases exercise
  one runner branch (classification + emit-verdict) in one file; five are the mandatory fail-closed
  regressions (incl. the POSIX one the plan review required), and the caller caps the cycle at 4 tasks.

### 2026-10-07 · planner · claude-opus-5-5 — plan review round 1 applied
- BLOCKING finding applied: degrade is limited to `viaBash` (win32 bash-launcher path). On POSIX a
  non-executable gate stays `error` → exit 2 (test #5) — `chmod -x` is not a gate bypass. All
  degrade tests now simulate win32 (NOBASH → ENOENT, 0o644 launcher → EACCES).
- IMPORTANT finding applied: resolver `null` (no bash) → no spawn, `spawn-unavailable` with cause
  `bash.exe not found` (no bare `bash` / cwd lookup).
- Non-win32 `fixText` removed (unreachable).

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-5-5
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- Status: DONE (ready for review)

### RED_OUTPUT
`yarn test tests/hooks/hookChainSpawnUnavailable.test.js` against the pre-change runner: `Tests  10 failed | 4 passed (14)`.
```
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 1. win32: missing bash no longer denies the Edit chain
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 2. results[] carries spawn-unavailable entries
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 3. win32 launches .sh through bash and keeps the gate real verdict
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 4. win32: non-executable launcher degrades with EACCES
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 7. win32: block-dangerous.sh launch failure stays fail-closed
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 10. decision JSON keeps its verdict and gains systemMessage
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 11. plain-text context is not rewritten into JSON
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 12. telemetry records spawn-unavailable with truthful failClosed
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 13. taxonomy block declares spawn-unavailable
FAIL  hook-chain-runner spawn-unavailable (win32 bash launcher only) > 14. win32: no bash found -> spawn-unavailable without spawning
Representative assertion errors:
AssertionError: protect-files.sh warned exactly once: expected +0 to be 1 // Object.is equality
AssertionError: expected { Object (scriptName, code, ...) } to match object { Object (scriptName, code, ...) }
AssertionError: expected 'UKit fail-closed hook stale-spec-guar…' to contain 'denied by gate'
AssertionError: expected '' to contain 'protect-files.sh could not be launche…'
AssertionError: expected +0 to be 2 // Object.is equality
AssertionError: the given combination of arguments (undefined and string) is invalid for this assertion. You can use an array, a map, an object, a set, a string, or a weakset instead of a string
AssertionError: expected '' to contain 'vision-router.sh could not be launched'
AssertionError: expected 'ok' to be 'spawn-unavailable' // Object.is equality
AssertionError: expected false to be true // Object.is equality
AssertionError: expected 2 to be +0 // Object.is equality
```
Notes: #5, #6, #8, #9 pass before and after (unchanged behaviour). #7 is RED pre-change only because the old runner ignored the resolver and spawned the script directly (exit 0); post-change it pins fail-closed. #1 pre-change failed at the warning assertion, not at status (the old runner never used the resolver, so exec scripts succeeded).

### Verification Output
Commands: `node --check template_project/.claude/ukit/runtime/hook-chain-runner.mjs` (SYNTAX_OK) and the 9-file `yarn test ...` from section Verification Commands.
```
stdout | tests/hooks/chainSessionEnd.test.js > SessionEnd chain residual cost > median wall-time over >=10 iterations is <= 300ms
SessionEnd residual median: 27.9ms (n=10, min=27.0, max=28.5)
 ✓ tests/hooks/chainSessionEnd.test.js (4 tests) 310ms
 Test Files  9 passed (9)
      Tests  67 passed (67)
   Start at  12:36:45
   Duration  9.59s (transform 85ms, setup 0ms, collect 151ms, tests 22.85s, environment 1ms, prepare 221ms)
Done in 9.97s.
```
Environment note: the worktree lacks the gitignored installed twin `.claude/` (settings.json, ukit/runtime). `chainSessionEnd.test.js` and `hookChainConsolidation.test.js` read it, so for the run above I copied main's `.claude/settings.json` + `.claude/ukit/runtime` into the worktree (gitignored; with the new runner/hook-process synced). Without the twin 4 tests fail for ENOENT reasons unrelated to this change. The copies remain untracked/gitignored in the worktree (a recursive rm was denied by the safety hook).

### Note
- Implementation: `resolveHookCommand` for non-.mjs steps; `command === null` synthesizes a launch failure without spawning; degrade only when `viaBash` and (null or spawnFailed+SPAWN_UNAVAILABLE_CODES) and file exists and not block-dangerous.sh; `continue` (chain not broken); `--emit-verdict`: warnings written once to stderr, injected as `systemMessage` into the decision JSON, or emitted as `{systemMessage}` when exit 0 with empty stdout; plain context stdout untouched. `lastFailedToVerdict`/`skippedFailClosed` untouched. Budget accounting unchanged (spawn-unavailable steps cost ~0 and set telemetry outcome).
- Nothing in INDEX.md/RUN.md touched. Orchestrator sync: cp `template_project/.claude/ukit/runtime/hook-chain-runner.mjs` to `.claude/ukit/runtime/`.
