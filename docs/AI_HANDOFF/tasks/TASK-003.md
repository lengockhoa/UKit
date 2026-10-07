# TASK-003 — omp bridge warning + `ukit doctor` detection for `.sh` launch failures

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-003 row), §3 (Consumers), §4, §5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, FR-007, §6 Observability, §8, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make the new `spawn-unavailable` outcome visible everywhere it is consumed: the omp bridge logs it
as a warning (never a block), and `ukit doctor` flags `.sh` launch failures (new kind, or legacy
`error` under 10 ms) with a platform-specific remedy (Git for Windows / `UKIT_BASH_BIN` on win32).

## Target Files

- `template_project/.omp/hooks/pre/ukit-bridge.js` — `translateExecResult` (:274): before the
  `infrastructure` branch, `if (failureKind === 'spawn-unavailable') return { block: false, warning, stdout: '', stderr }`
  with `warning` per SPEC FR-006. Nothing else changes.
- `src/core/hookChainDoctor.js` — add `'spawn-unavailable'` to `FAILURE_OUTCOMES` (:21);
  `inspectHookChainHealth({ projectRoot, now, platform = process.platform })`; collect
  `launchFailures` for every chain row (before the `FAILURE_OUTCOMES` `continue` at :137) — `.sh`
  entries with `failureKind 'spawn-unavailable'` (any platform) or, only when `platform === 'win32'`,
  legacy `error` with `elapsedMs < 10`; exclude `spawn-unavailable` entries from `gateFailures`
  (:154-159); add escalation + the single Windows remedy (SPEC FR-007 exact string; no non-win32
  remedy); return a warning when only launch evidence exists. A fast POSIX `.sh` `error` stays in
  the existing gate-failure path (unchanged).
- `tests/hooks/ompBridgeSpawnUnavailable.test.js` (new) — bridge tests below.
- `tests/cli/hookChainDoctor.test.js` — append a `describe('spawn-unavailable launch detection')` block; existing tests untouched.

Post copy-back sync (orchestrator, gitignored installed twin — `cp` then `cmp`):
`.omp/hooks/pre/ukit-bridge.js`. (`src/` has no twin.)

## Progress

- 2026-10-07T12:31:00 · milestone: RED→GREEN consumers · last-green: 6 verification files (225 tests; live-twin parity case passes once copy-back twin exists) · files: template_project/.omp/hooks/pre/ukit-bridge.js, src/core/hookChainDoctor.js, tests/hooks/ompBridgeSpawnUnavailable.test.js, tests/cli/hookChainDoctor.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `bridge: spawn-unavailable becomes a warning, never a block` | `translateExecResult('stale-spec-guard.sh', { failureKind: 'spawn-unavailable', code: 0, stdout: '', stderr: 'UKit WARNING: hook stale-spec-guard.sh could not be launched (ENOENT) and was SKIPPED — fail-closed gate NOT enforced. Fix: …\n' })` → `block === false`, `warning === <stderr>.trim()`, `stdout === ''` | none |
| 2 | edge (empty input) | `bridge: empty stderr gets the fallback warning` | `warning === 'stale-spec-guard.sh could not be launched and was skipped (spawn-unavailable) — install Git for Windows or set UKIT_BASH_BIN.'` | `stderr: ''` |
| 3 | edge (leak) | `bridge: spawn-unavailable never forwards stdout` | entry `stdout: 'SECRET-CTX'` → returned `stdout === ''` | none |
| 4 | regression | `bridge: failureKind error on a fail-closed gate still blocks` | `translateExecResult('protect-files.sh', { failureKind: 'error', code: 1, stdout: '', stderr: 'spawn ENOENT' }).block === true` | none |
| 5 | integration (happy) | `bridge chain: unavailable gate + ok gate passes with one logged warning` | `runScriptChain(pi, ['protect-files.sh','stale-spec-guard.sh'], payload, { projectRoot: tmp })` with `pi.exec` resolving `{ code: 0, killed: false, stderr: '', stdout: JSON.stringify({ results: [ {scriptName:'protect-files.sh',code:0,killed:false,failureKind:'spawn-unavailable',stdout:'',stderr:'UKit WARNING: hook protect-files.sh could not be launched (ENOENT) …\n'}, {scriptName:'stale-spec-guard.sh',code:0,killed:false,failureKind:'ok',stdout:'',stderr:''} ] }) }` → `block === false`; `warnings.length === 1`; `warnings[0]` contains `protect-files.sh` | fake `pi` as in `ompHookBridge.test.js` `makeTransportFailingPi`; tmp projectRoot |
| 6 | edge (ordering) | `bridge chain: a later real exit-2 block still wins` | second entry `{ failureKind: 'exit-code', code: 2, stderr: 'real block' }` → `block === true`, `reason === 'real block'` | as #5 |
| 7 | unit (happy) | `doctor win32: spawn-unavailable .sh rows produce the Windows remedy` | `inspectHookChainHealth({ projectRoot: tmpDir, platform: 'win32' })` → `passed false`, `severity 'warning'`, `detail` contains `.sh hook(s) could not be launched: protect-files.sh`, `remedy` contains `UKIT_BASH_BIN` and `Git for Windows`; `detail` does NOT contain `fail-closed gate(s) failed: protect-files.sh` | row `chainRow({ outcome: 'spawn-unavailable', scripts: [scriptEntry({ scriptName: 'protect-files.sh', failureKind: 'spawn-unavailable', code: 0, failClosed: true, elapsedMs: 3 })] })` |
| 8 | regression (platform — POSIX unchanged) | `doctor non-win32: a fast .sh error is still a gate failure, not a launch failure` | `platform: 'darwin'` → `detail` contains `fail-closed gate(s) failed: protect-files.sh` and does NOT contain `could not be launched`; `remedy` does NOT contain `UKIT_BASH_BIN` | row `outcome: 'error'`, entry `{ scriptName: 'protect-files.sh', failureKind: 'error', code: 1, failClosed: true, elapsedMs: 3 }` |
| 9 | edge (boundary) | `doctor win32: legacy error rows flag only under 10 ms` | `elapsedMs: 9` → `detail` contains `could not be launched: stale-spec-guard.sh`; `elapsedMs: 10` → `detail` does NOT contain `could not be launched` (still a warning via the existing `error` path) | `outcome: 'error'`, entry `{ scriptName: 'stale-spec-guard.sh', failureKind: 'error', failClosed: true }` |
| 10 | edge (kind) | `doctor: .mjs error steps are never launch failures` | entry `{ scriptName: 'block-dangerous.mjs', failureKind: 'error', elapsedMs: 2 }`, win32 → `detail` does NOT contain `could not be launched` | `outcome: 'error'` |
| 11 | edge (row outcome) | `doctor: launch failure inside an exit-code row is still reported` | row `outcome: 'exit-code'`, entry `.sh` `spawn-unavailable` → `passed false`, `severity 'warning'`, `detail` contains `could not be launched` | none |

## Test Files

- `tests/hooks/ompBridgeSpawnUnavailable.test.js` (new) — import `translateExecResult`, `runScriptChain`
  from `../../template_project/.omp/hooks/pre/ukit-bridge.js` (same import as `tests/hooks/ompHookBridge.test.js`).
- `tests/cli/hookChainDoctor.test.js` — new describe block reusing `writeTelemetryRows`, `chainRow`, `scriptEntry`.

## Verification Commands

No lint/typecheck script exists in `package.json`; `node --check` is the syntax gate.

```bash
node --check template_project/.omp/hooks/pre/ukit-bridge.js
node --check src/core/hookChainDoctor.js
yarn test tests/hooks/ompBridgeSpawnUnavailable.test.js tests/hooks/ompHookBridge.test.js tests/cli/hookChainDoctor.test.js tests/cli/doctorCommand.test.js tests/audit/hooksPolicy.test.js tests/core/observability/chain.test.js
```

## Acceptance Criteria

- [ ] All 11 tests pass; #1, #2, #3, #7, #9 (9 ms case), #11 fail (RED); #8 passes before AND after (POSIX unchanged) against the pre-change files.
- [ ] Existing `ompHookBridge.test.js`, `hookChainDoctor.test.js`, `doctorCommand.test.js`, `hooksPolicy.test.js` green unchanged.
- [ ] Doctor stays advisory (severity `warning`, `remediationClass: 'advisory'`; doctor exit code unaffected).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- none (consumes only the `'spawn-unavailable'` string contract from SPEC FR-004; tests use synthetic rows/entries)

## Interfaces

- Consumes: SPEC FR-004 string contract — results/telemetry entry `{ scriptName, code: 0, killed: false, failureKind: 'spawn-unavailable', stdout: '', stderr: 'UKit WARNING: hook <name> could not be launched (<errno>) …\n' }`.
- Produces:
  - `export async function inspectHookChainHealth({ projectRoot, now = Date.now(), platform = process.platform } = {})` — same return shape as today.
  - `translateExecResult(scriptName, execResult)` — new branch `{ block: false, warning: string, stdout: '', stderr }` for `failureKind === 'spawn-unavailable'`.

---

## Discussion

### 2026-10-07 · planner · claude-opus-5-5
- `src/cli/commands/doctor.js` already prints `detail` and `remedy` for warnings (:754-763) — do not edit it.
- Keep `BASE_REMEDY` as the leading clause (existing O6 tests pin it); append the launch remedy.
- The bridge's `TIMEOUT_STAYS_CLOSED` is irrelevant here: the runner never emits `spawn-unavailable`
  for `block-dangerous.sh` (TASK-002 keeps it `error`).

### 2026-10-07 · planner · claude-opus-5-5 — task-budget dismissal
- Validator `VERDICT: needs_breakdown` dismissed: 4 files / 11 tests > budget: two small independent consumers (bridge 1 branch, doctor 1 scan) each with its own test file; the caller caps the cycle at 4 tasks and maxParallelAgents=2, so a 5th task would add a wave without shortening the run.

### 2026-10-07 · planner · claude-opus-5-5 — plan review round 1 applied
- Doctor launch-failure detection for legacy `error` rows is limited to `platform === 'win32'`;
  `spawn-unavailable` rows (emitted only by the win32 launcher path) are flagged on any platform.
  The non-win32 "rerun `ukit install`" remedy is removed (unreachable after the runner change);
  test #8 is now a POSIX-unchanged regression.

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5-5
EXECUTOR_SUBAGENT: Claude:feature-implementer
Status: DONE
Note: `node_modules` in the worktree is a gitignored symlink to the main checkout's (needed to run vitest). The gitignored live twin `.omp/hooks/pre/ukit-bridge.js` does not exist in the worktree, so `ompHookBridge.test.js` case "live/template bridge parity" fails with ENOENT there; it is environmental (orchestrator copy-back sync of the twin, per task). Verified: with the twin temporarily copied from the template, ompHookBridge.test.js = 123/123 pass (twin then removed). Test #8 and #10 pass pre- and post-change (POSIX unchanged / .mjs ignored).

### RED_OUTPUT
Command: `yarn test tests/hooks/ompBridgeSpawnUnavailable.test.js tests/cli/hookChainDoctor.test.js` (pre-implementation)
```
 × bridge chain: unavailable gate + ok gate passes with one logged warning   (expected +0 to be 1)
 × bridge: empty stderr gets the fallback warning                            (warning undefined)
 × bridge: spawn-unavailable becomes a warning, never a block                (warning undefined)
 × bridge: spawn-unavailable never forwards stdout                           (expected 'SECRET-CTX' to be '')
 × doctor win32: legacy error rows flag only under 10 ms                     (no 'could not be launched')
 × doctor win32: spawn-unavailable .sh rows produce the Windows remedy
 × doctor: launch failure inside an exit-code row is still reported          (expected true to be false)
 Test Files  2 failed (2)
      Tests  7 failed | 17 passed (24)
```
Failing set = #1,2,3,5,7,9,11 as expected; #4,#6,#8,#10 pass pre-change (regressions/guards).

### Verification Output
```
$ node --check template_project/.omp/hooks/pre/ukit-bridge.js   -> exit 0
$ node --check src/core/hookChainDoctor.js                      -> exit 0
$ yarn test tests/hooks/ompBridgeSpawnUnavailable.test.js tests/hooks/ompHookBridge.test.js tests/cli/hookChainDoctor.test.js tests/cli/doctorCommand.test.js tests/audit/hooksPolicy.test.js tests/core/observability/chain.test.js
 ✓ tests/cli/doctorCommand.test.js (63 tests)
 ✓ tests/audit/hooksPolicy.test.js (11 tests)
 ✓ tests/hooks/ompBridgeSpawnUnavailable.test.js (6 tests)
 ✓ tests/cli/hookChainDoctor.test.js, tests/core/observability/chain.test.js
 ❯ tests/hooks/ompHookBridge.test.js (123 tests | 1 failed)  -- only "live/template bridge parity": ENOENT .omp/hooks/pre/ukit-bridge.js (gitignored twin absent in worktree)
 Test Files  1 failed | 5 passed (6)
      Tests  1 failed | 224 passed (225)
```
With the twin present (copied then removed): `tests/hooks/ompHookBridge.test.js` Tests 123 passed (123).
