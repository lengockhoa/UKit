# TASK-014 — Bound hook stdin before shell materialization

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H01

## Goal
Replace `INPUT=$(cat)` hot wrappers with a shared bounded stdin transport that starts deadline accounting before payload copying. Preserve full payload only where correctness requires it, via bounded temp-file streaming.

## Target Files
- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — migrate wrappers.
- `.claude/ukit/runtime/hook-input.mjs`, template mirror — new bounded reader API.
- `tests/hooks/hookInputBounds.test.js` — regression/contract tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | 32 MiB watchdog payload | Node deadline starts without shell env copy; payload policy is explicit |
| edge | malformed/truncated JSON | advisory hooks fail open; fail-closed security hooks reject safely without echo |
| edge | payload over configured cap | temp-file/stream path used or explicit classified refusal, never E2BIG |
| happy | normal payload parity | hook output/status unchanged |

## Test Files
- `tests/hooks/hookInputBounds.test.js`
- `tests/hooks/sensitiveDataGuard.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No latency-sensitive wrapper materializes unbounded stdin in a shell variable.
- [ ] Sensitive-data guard remains fail-closed/default-ON and never echoes a match.
- [ ] Live/template hooks remain byte-identical.

## Dependencies
- none

## Interfaces
- Consumes: hook JSON from stdin.
- Produces: `readHookInput({maxBytes, overflowPolicy}) -> Promise<{text,truncated,tempPath}>`.

## Discussion
Do not use a universal truncation policy: tool-result recording may use a temp file; security inspection must reject unknown overflow rather than silently skip scanning.

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: - (inline rescue on main tree after 2 silent executor-agent deaths at this slot)
RED_OUTPUT: `yarn vitest run tests/hooks/hookInputBounds.test.js tests/consistency/templateParity.test.js` → `Tests  12 failed | 3 passed (15)` — hook-input.mjs/sh missing (cannot find module), all wrappers still matched /INPUT\s*=\s*"?\$\(cat\)"?/, guard overflow returned 126 not 2, parity diverged on all 18 hooks. Pastes of representative failures: `expect(source).toMatch(/ukit_stage_hook_input/)` failed at hookInputBounds.test.js:143; `expected 126 to be 2` at :172.
Implementation: new `templates/.claude/ukit/runtime/hook-input.sh` (`ukit_stage_hook_input <max> <policy>` → mktemp + `head -c max+1` + drain remainder (no producer EPIPE) + overflow classify; `ukit_cleanup_hook_input`) and `hook-input.mjs` (canonical `readHookInput({maxBytes, overflowPolicy}) -> {text,truncated,tempPath}`, HookInputOverflow after full drain; CLI `--max-bytes/--policy/--out`, one JSON report line, exit 2 refuse). Migrated all 18 template wrappers with `INPUT=$(cat)`: shell/pipe consumers keep a BOUNDED shell var re-read from the staged file; env-consumers (9 heredoc/-e sites) now receive `INPUT_FILE=<staged path>` and read the file in JS — payload never travels through execve env (kills macOS ARG_MAX/E2BIG class) nor materializes unbounded. Policies: sensitive-data-guard = refuse 2 MiB (silent exit 2 overflow, fail-closed posture unchanged, still never echoes); record-execution + compress-output = temp-file 32 MiB; task-watchdog = truncate 65536 (behavior preserved); all others = truncate 2 MiB. Deadline still armed inside node heredocs before payload use; shell staging is O(max) for the read plus a discard-only drain.
Verification Output: `yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js tests/consistency/hookWatchdogCoverage.test.js` → `Test Files  4 passed (4) / Tests  54 passed (54)` (13 new bounds tests incl. 32 MiB CLI regression <10s and 4 MiB guard-refuse-no-echo; parity template↔live byte-equal, install-rendered files ({{ }} placeholders, e.g. session-start.md) excluded by design). bash -n clean on all 19 wrappers + helper. Live mirrors cp'd from templates and exercised by the session's own hook chain during verification (no hangs).
Note: pre-existing stale test `blocks a password assignment with a long value` contradicted the guard's documented format-true-only contract (keyword-assignment lane removed on purpose after round-17 false positives) and failed before this change; updated to assert the documented allow posture with no-echo kept. Live `.claude/hooks` mirrors are untracked by design; parity is enforced by tests, not git. Maintainer note for release: end-user repos need `ukit install` to receive the new runtime helper alongside the migrated wrappers.
Status: PASS
