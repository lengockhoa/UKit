# Handoff Plan — C96 Windows `.sh` hook launch fix

Spec: `docs/AI_HANDOFF/SPEC.md` (FR-001..FR-009). Base: `main`. Max parallel agents: 2.

## §1 Intent

On Windows, every UKit `.sh` hook fails to spawn because `CreateProcess` ignores shebangs
(`hook-process.mjs:81 spawn(scriptPath, [])`). Fail-closed `.sh` gates then make
`hook-chain-runner.mjs --emit-verdict` exit 2, so Claude Code (and omp through the bridge) deny
100% of Edit/Write/Bash calls. Users are locked out; reinstall does not help.

Success =
1. On win32 `.sh` steps launch as `<bash.exe> <C:/forward/slash/path.sh>` and return their real
   verdicts; POSIX resolution is unchanged (`spawn(scriptPath, [])`). The bash launcher is always an
   absolute path (never a bare/cwd-resolved `bash`, never WSL's System32/WindowsApps `bash.exe`).
2. On win32 only, a `.sh` step launched through the bash launcher whose launcher was not found or
   never started (script file present) becomes `failureKind:'spawn-unavailable'`: chain continues,
   exit 0 unless another step blocks, visible warning (stderr + `systemMessage`) naming gate, cause
   and fix.
3. POSIX behaviour is identical to 3.4.21, failures included (a non-executable gate still exits 2).
   Timeouts, signals, overflow, real non-zero exits, `.mjs` in-proc errors, missing gate files and
   `block-dangerous.sh` stay fail-closed on every platform (regression tests prove it).
4. `ukit doctor` flags `.sh` launch failures with the Windows remediation; omp bridge surfaces the
   warning; `*.sh` pinned to LF; CHANGELOG/INTERNALS/INSTALL document it.

## §2 Scope

In scope (4 tasks):

| Task | Owns files (exclusive) | Spec |
|------|------------------------|------|
| TASK-001 | `template_project/.claude/ukit/runtime/hook-process.mjs`, `tests/hooks/hookProcessWindowsBash.test.js` (new) | FR-001, FR-002 |
| TASK-002 | `template_project/.claude/ukit/runtime/hook-chain-runner.mjs`, `tests/hooks/hookChainSpawnUnavailable.test.js` (new) | FR-003, FR-004, FR-005 |
| TASK-003 | `template_project/.omp/hooks/pre/ukit-bridge.js`, `src/core/hookChainDoctor.js`, `tests/hooks/ompBridgeSpawnUnavailable.test.js` (new), `tests/cli/hookChainDoctor.test.js` | FR-006, FR-007 |
| TASK-004 | `.gitattributes` (new), `template_project/.claude/.gitattributes` (new), `manifests/platform.full.yaml`, `CHANGELOG.md`, `docs/UKIT_INTERNALS.md`, `template_project/docs/UKIT_INTERNALS.md`, `docs/INSTALL.md`, `tests/manifest/shellLfAttributes.test.js` (new) | FR-008, FR-009 |

Post copy-back twin sync (gitignored installed copies, done by the orchestrator, `cp` + `cmp`):
`.claude/ukit/runtime/hook-process.mjs` (TASK-001), `.claude/ukit/runtime/hook-chain-runner.mjs`
(TASK-002), `.omp/hooks/pre/ukit-bridge.js` (TASK-003). TASK-004 has no runtime twin
(root `.claude/` is gitignored; `.claude/.gitattributes` in this repo is not needed).

No two tasks share a file. Same-wave constraint satisfied (see §3 waves).

Direct `.sh` spawn-site sweep result (SPEC §1): only `hook-process.mjs:81` via
`hook-chain-runner.mjs:320`. Claude Code (`settings.json`) and omp (`ukit-bridge.js:600`
`pi.exec(node, [runner, …])`) both go through the runner; Codex ships no hook wiring.

Out of scope this cycle:
- Version bump / npm publish / `docs/WORKLOG.md` C96 entry — orchestrator (Phase F, ships 3.4.22).
- Using WSL `bash.exe` as a launcher (resolver skips System32/WindowsApps; `UKIT_BASH_BIN` overrides).
- FOLLOW-UP (next cycle, queued in INDEX.md): `protect-files.sh:114-123` matches `*/.git/*` and
  similar patterns against forward-slash paths only; once the gate actually runs on Windows a
  backslash `file_path` (`C:\p\.git\x`) may not match. Needs its own gate change + tests.
- Runtime CRLF stripping of `.sh` files; rewriting `.sh` hooks as `.mjs`.
- Legacy queue carried unchanged in INDEX.md "Queued": SO-008 adaptive budgets/model routing,
  SO-009 prompt-cache/fork experiments, roadmap GO-criteria measurement, planner-parity (omp
  `§7 Global Constraints`). No stale task records, no `Ready for AI` items in `docs/TASKS.md`; the
  only uncommitted change is `docs/AI_HANDOFF/RUN.md` (orchestrator-owned, untouched).

## §3 Approach

**Resolver in `hook-process.mjs` (TASK-001).** Export `toBashPath`, `resolveWindowsBash`,
`resolveHookCommand`, `SPAWN_UNAVAILABLE_CODES`; add `spawnImpl` injection and
`spawnFailed`/`errorCode` to `runHookProcess`. `spawnFailed` is derived from event order
(`'error'` before `'spawn'`, or synchronous throw) — never from timing. Rejected: a new
`hook-shell.mjs` module — a static import of a new file crashes the runner on a partial update
(the runner already dynamic-imports `block-breaker.mjs` for that reason). Rejected: `shell: true`
— cmd.exe quoting of paths with spaces and no POSIX parity. Forward-slash conversion is required
because `dirname "C:\a\b\x.sh"` returns `.` in bash, which would break every hook's
`HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"`. Candidate order per SPEC FR-001 adds
`CLAUDE_CODE_GIT_BASH_PATH` (Claude Code's own Git-Bash override) and the per-user
`%LOCALAPPDATA%\Programs\Git\bin\bash.exe` to the user-supplied list; `UKIT_BASH_BIN` wins and is
used verbatim when absolute (relative values ignored). The last resort is NOT a bare `'bash'`:
libuv resolves a bare name against the child's cwd (`projectRoot`) before PATH on Windows, so a
`bash.exe` committed to a cloned repo would run as every hook. Instead the resolver scans absolute
`PATH`/`Path` entries with `exists()`, skipping `%SystemRoot%\System32` and `…\Microsoft\WindowsApps`
(WSL launchers that cannot open `C:/…` paths), and returns an absolute path or `null`.
`resolveHookCommand` returns `{ command, args, viaBash }` so the runner knows whether a launcher was
substituted. `windowsHide: true` avoids a console flash per hook on Windows.

**Runner (TASK-002).** Non-`.mjs` steps use `resolveHookCommand(scriptPath)`. Classification
`spawn-unavailable` requires `viaBash && (command === null || (spawnFailed &&
SPAWN_UNAVAILABLE_CODES.has(errorCode))) && existsSync(scriptPath) && scriptName !== 'block-dangerous.sh'`.
Chosen default (SPEC §14, plan review round 1 BLOCKING): degrade applies ONLY to the win32
bash-launcher path. On POSIX (and for win32 direct spawns) every spawn error stays `error` →
fail-closed exactly as in 3.4.21; otherwise `chmod -x .claude/hooks/protect-files.sh` would be a
one-command gate bypass. `command === null` → no spawn; cause `bash.exe not found`. Missing gate
file stays fail-closed (tamper/corrupt install; keeps the existing
`missing script in chain → fail-closed for gate scripts` test). EMFILE/EAGAIN stay fail-closed
(transient). Warnings: stderr once + `systemMessage` when stdout is free or a decision JSON; plain
context stdout untouched. The runner CLI cannot take an injected platform, so `resolveHookCommand`
honours `UKIT_HOOK_SHELL_PLATFORM` (documented diagnostic override; affects command resolution only,
never `GROUP_KILL_SUPPORTED`) — tests run the real runner as "win32" with `UKIT_BASH_BIN=<real bash>`
(proves `$0`/exit-code pass-through), `UKIT_BASH_BIN=/nonexistent/bash.exe` (ENOENT degrade) and
`UKIT_BASH_BIN=<0o644 file>` (EACCES degrade), plus a POSIX regression (non-exec gate → exit 2).
Non-`.sh` steps in tests (extension-less executables) stay direct spawns under simulated win32, which
lets one chain mix an unavailable `.sh` gate with a working real-block / decision / context step —
`realBlock` and decision ownership are name-independent (runner :406-409, :592-594).

**Consumers (TASK-003).** omp bridge `translateExecResult` gets a `spawn-unavailable` branch
(warning, never block, stdout dropped). Doctor adds `spawn-unavailable` to `FAILURE_OUTCOMES`,
scans every row's `scripts[]` for `.sh` launch failures (`spawn-unavailable` on any platform, or
legacy `error` < 10 ms only when `platform === 'win32'`; a fast POSIX `.sh` error stays an ordinary
gate failure) and appends the single Windows remedy; `spawn-unavailable` gates are excluded from the "budget/path
problem" escalation. `platform` injectable. Kept small: one helper + one escalation branch.

**Docs/LF (TASK-004).** Root `.gitattributes` + shipped `.claude/.gitattributes` (`*.sh text
eol=lf`, scoped to `.claude/` in user projects, manifest item with `mergeStrategy: skip` so a user
file is never overwritten). CHANGELOG entry is written under `## Unreleased (3.4.22)` — NOT a
versioned heading — because `tests/consistency/releaseTruthfulness.test.js` requires the first
`## X.Y.Z - ` heading to equal `package.json` (3.4.21) until the orchestrator bumps; the orchestrator
renames it to `## 3.4.22 - 2026-10-07` at release.

**Waves** (dependencies only where a symbol is imported):
- Wave 1: TASK-001, TASK-003, TASK-004 (all `Dependencies: none`; TASK-003 consumes only the
  `'spawn-unavailable'` string contract and synthetic rows; TASK-004 is docs/config).
- Wave 2: TASK-002 (imports `resolveHookCommand`, `SPAWN_UNAVAILABLE_CODES` from TASK-001).
With max 2 parallel agents, wave 1 runs TASK-001 + TASK-003 first so TASK-002 can start as soon as
TASK-001 lands.

## §4 Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| happy | resolveHookCommand win32 default Git path | `{command:'C:\\Program Files\\Git\\bin\\bash.exe', args:['C:/proj/.claude/hooks/protect-files.sh']}` |
| happy | POSIX passthrough (darwin, linux) | `{command: scriptPath, args: []}`, `exists` never called |
| happy | bash-launched non-exec script keeps `$0`/HOOK_DIR + exit 2 | `code 2`, stdout = hooks dir realpath, `spawnFailed false` |
| happy | runner simulated win32, `UKIT_BASH_BIN=/nonexistent/bash.exe`: Edit chain of 3 fail-closed `.sh` gates degrades | exit 0, one `(ENOENT)` warning per gate (all 3 → chain continued), stdout JSON `systemMessage` names all 3 |
| happy | runner simulated win32 + real bash: gate denies via HOOK_DIR marker | exit 2, stderr `denied by gate` |
| happy | doctor win32 spawn-unavailable rows | warning, detail `.sh hook(s) could not be launched: protect-files.sh`, remedy has `UKIT_BASH_BIN` + `Git for Windows` |
| happy | bridge spawn-unavailable entry | `block:false`, `warning === stderr.trim()` |
| edge (precedence) | absolute `UKIT_BASH_BIN` beats `CLAUDE_CODE_GIT_BASH_PATH`, no exists check; relative `UKIT_BASH_BIN` ignored | command = UKIT_BASH_BIN value / falls through |
| edge (PATH scan / security) | PATH `System32;WindowsApps;.;;relative;D:\msys64\usr\bin` with every `bash.exe` "existing" | `D:\msys64\usr\bin\bash.exe`; System32, WindowsApps, `.`, relative never probed |
| edge (planting / none found) | only a cwd/relative `bash.exe` exists | `resolveWindowsBash` → `null`; `resolveHookCommand` → `{command:null, viaBash:true}`; runner → `spawn-unavailable` (`bash.exe not found`), no spawn |
| edge (malformed) | `exists` throws / scriptPath undefined | `null` / `{command:'', args:[], viaBash:false}`, no throw |
| edge (permission) | runner simulated win32, `UKIT_BASH_BIN=<0o644 file>` | exit 0, warning `(EACCES)` + `Git for Windows` + `UKIT_BASH_BIN` |
| regression (POSIX, BLOCKING) | no override, non-executable `protect-files.sh` present | exit 2, stderr `could not produce a verdict`/`broke before`, entry `failureKind:'error'`, no `UKit WARNING` (3.4.21 behaviour) |
| edge (event ordering) | `'error'` after `'spawn'` | `spawnFailed:false`, `failureKind:'error'` |
| edge (sync throw) | spawnImpl throws `EINVAL` | `spawnFailed:true, errorCode:'EINVAL', code:1, failureKind:'error'` |
| edge (missing file) | simulated win32 + missing bash, `/nonexistent/protect-files.sh` | exit 2, failureKind `error` (unchanged) |
| edge (security) | simulated win32 + missing bash, `block-dangerous.sh` present | exit 2, failureKind `error` |
| edge (later block wins) | unavailable gate then gate exit 2 | exit 2, stderr has real reason |
| edge (stdout shape) | decision-JSON owner + warning / plain context + warning | JSON has `systemMessage` / stdout has no `systemMessage` |
| edge (boundary) | doctor legacy `error` at 9 ms vs 10 ms | flagged / not flagged |
| edge (platform) | doctor darwin, legacy `.sh` `error` at 3 ms | NOT a launch failure; detail keeps `fail-closed gate(s) failed: protect-files.sh` (POSIX unchanged) |
| edge (repo invariant) | `git ls-files --eol -- '*.sh'` | every line `i/lf` |
| regression | timeout / exit 1 on fail-closed gate | exit 2 (unchanged) |
| regression | bridge `error` code 1 on protect-files.sh | `block:true` (unchanged) |
| regression | existing suites `hookChainFailureSurface`, `hookChainConsolidation`, `chainSessionEnd`, `hookProcessTree`, `ompHookBridge`, `hookChainDoctor` | all green |

## §5 Verification

The project defines NO lint or typecheck script (`package.json` scripts: test, test:release-core,
test:artifact, test:liveness, test:handoff, docs:render:check, …). Syntax is checked with
`node --check` on every edited `.mjs`/`.js` runtime file instead.

```bash
# TASK-001
node --check template_project/.claude/ukit/runtime/hook-process.mjs
yarn test tests/hooks/hookProcessWindowsBash.test.js tests/hooks/hookProcessTree.test.js tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js
# TASK-002
node --check template_project/.claude/ukit/runtime/hook-chain-runner.mjs
yarn test tests/hooks/hookChainSpawnUnavailable.test.js tests/hooks/hookChainFailureSurface.test.js tests/hooks/hookChainConsolidation.test.js tests/hooks/chainSessionEnd.test.js tests/hooks/chainTelemetrySpawn.test.js tests/hooks/chainTelemetryRowShape.test.js tests/hooks/hookChainModuleSteps.test.js tests/hooks/hookChainRunnerExit.test.js tests/core/observability/chain.test.js
# TASK-003
node --check template_project/.omp/hooks/pre/ukit-bridge.js
yarn test tests/hooks/ompBridgeSpawnUnavailable.test.js tests/hooks/ompHookBridge.test.js tests/cli/hookChainDoctor.test.js tests/cli/doctorCommand.test.js tests/audit/hooksPolicy.test.js
# TASK-004
yarn test tests/manifest/ tests/consistency/instructionRender.test.js tests/consistency/releaseTruthfulness.test.js tests/integration/artifactReferenceIntegrity.test.js
yarn docs:render:check
# Cycle boundary (orchestrator)
yarn test
```

## §6 Acceptance

- [ ] `resolveHookCommand` returns an absolute bash + forward-slash path on win32 (`viaBash:true`), direct spawn on POSIX; PATH scan skips System32/WindowsApps/relative entries; `null` when no bash (TASK-001 tests 1-8).
- [ ] `runHookProcess` exposes `spawnFailed`/`errorCode` from event order; legacy fields unchanged (TASK-001 tests 9-13, `hookProcessTree` green).
- [ ] Simulated win32: un-launchable `.sh` gates (ENOENT, EACCES, bash not found) exit 0 with warning + `systemMessage`; real bash returns the gate's real exit 2 (TASK-002 tests 1-4, 10-11).
- [ ] POSIX non-executable fail-closed gate still exits 2 with `failureKind:'error'` (TASK-002 test 5).
- [ ] Missing gate file, `block-dangerous.sh`, timeout, real non-zero exit, later real block all still exit 2 (TASK-002 tests 6-9; existing failure-surface suites green).
- [ ] Telemetry rows record `spawn-unavailable` with truthful `failClosed` (TASK-002 test 12).
- [ ] omp bridge warns, never blocks, on `spawn-unavailable`; `error` still blocks (TASK-003 tests 1-6).
- [ ] `ukit doctor` prints the Windows remedy for win32 launch failures; POSIX fast `.sh` errors stay gate failures (TASK-003 tests 7-11).
- [ ] `*.sh text eol=lf` in root and shipped `.claude/.gitattributes`; manifest item present; all indexed `.sh` are LF (TASK-004 tests 1-4).
- [ ] CHANGELOG `## Unreleased (3.4.22)` + INTERNALS (twins identical) + INSTALL troubleshooting (TASK-004 test 5).
- [ ] Full `yarn test` green at cycle boundary.

## Planner Report
PLANNER_MODEL: claude-opus-5-5
PLAN_REVIEW: Approved by claude-opus-5-5

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: (round 1) win32-only degrade via `viaBash`, absolute-only bash resolution with PATH scan + `null`, POSIX fail-closed regression test; moved the resolver from a proposed new `hook-shell.mjs` into `hook-process.mjs`
(partial-update crash risk); changed the CHANGELOG heading to `## Unreleased (3.4.22)` after finding
`releaseTruthfulness.test.js` pins the first versioned heading to package.json; made TASK-003/004
dependency-free (string contract only) to widen wave 1; excluded `spawn-unavailable` gates from the
doctor's "budget/path problem" escalation so the remedy is not misleading.
Known gaps: (1) A non-Git bash found by the PATH scan (e.g. MSYS2/Cygwin) is accepted; it handles
`C:/…` paths, but is not Git Bash — `UKIT_BASH_BIN` pins a specific one. (2) No real Windows host in
CI — win32 is simulated via injected platform/exists and `UKIT_HOOK_SHELL_PLATFORM` with a real
POSIX bash; Git-Bash acceptance of `C:/…` paths is asserted from Git-for-Windows behaviour, not
executed. (3) `protect-files.sh` forward-slash-only patterns on Windows backslash paths — recorded
follow-up (§2), not fixed this cycle. (Round 1: the former gap "POSIX exec-bit fail-open" is
removed — POSIX now stays fail-closed.)

## Plan Review Log

### Round 1 — 2026-10-07 · claude-opus-5-5
Status: Issues Found

COMPLETENESS:
  - none. All FR-001..FR-009 have Given/When/Then or a command. Every test file named in §5 exists. The project has no lint/typecheck script, so `node --check` is a valid substitute. The four layers that do not apply are marked N/A with a reason.
CONSISTENCY:
  - BLOCKING (security/scope). SPEC §2 bullet 3, §4 journey 5, §14 row 1, PLAN §3 "Runner" and Planner Known gap (3) apply `spawn-unavailable` degrade on every platform. The user asked for a Windows fix with POSIX behaviour unchanged. Today on POSIX, a gate file that loses its exec bit (`spawn` → EACCES at hook-process.mjs:81 → `'error'` → runner :389 break → :628-640 exit 2) fails closed. Under this plan the chain continues with only a warning. This creates a one-command bypass on POSIX: `chmod -x .claude/hooks/protect-files.sh` (or `stale-spec-guard.sh`, `context-hardcap-gate.sh`, or `handoff-model-guard.sh` outside handoff mode) disables that gate. block-dangerous.mjs does not gate `chmod`; only handoff-model-guard.sh:385 matches it, and only in handoff mode. The `block-dangerous.sh` carve-out does not cover protect-files.sh or the other three gates. Fix: in FR-004, classify `spawn-unavailable` only when `resolveHookCommand` actually substituted a bash launcher (resolved platform `win32`, i.e. `command !== scriptPath`). On POSIX, a spawn error stays `error` and fails closed exactly as in 3.4.21. Then (1) drop journey 5 and the §14 row 1 rationale; (2) rewrite the §4 tests "runner: Edit chain with EACCES gates degrades" and "edge (security) block-dangerous.sh non-exec" to use simulated win32 (`UKIT_HOOK_SHELL_PLATFORM=win32` + `UKIT_BASH_BIN=/nonexistent`); (3) add a regression test: POSIX non-exec `protect-files.sh` → exit 2 + `chain broke`/`could not produce a verdict` (unchanged); (4) remove or limit the non-win32 `fixText` (FR-004) and the doctor remedy (FR-007), which become reachable only through the env override.
  - PLAN §1 Success 3 ("stay fail-closed exactly as in 3.4.21") contradicts journey 5 as currently written. The fix above resolves this.
CLARITY:
  - IMPORTANT (security, win32). The FR-001 candidate (6) is the literal `'bash'`, spawned with `cwd: projectRoot`. On Windows, libuv `search_path` checks the child's cwd before PATH for a bare filename, so a cloned repo that contains `bash.exe` at its root would run as every `.sh` hook (binary planting). PATH lookup can also return WSL `System32\bash.exe`, which is Known gap (1). Fix: resolve candidate 6 by scanning `env.PATH`/`env.Path` entries with `exists(join(dir,'bash.exe'))`. Skip `%SystemRoot%\System32` and return the absolute path. If nothing is found, return a value that fails to spawn (e.g. the default Git path) so the result is `spawn-unavailable`, never a cwd lookup. Add a test: the cwd-planted candidate is ignored, and the System32 entry is skipped.
  - minor. The Git-Bash path form is sound. Use `Git\bin\bash.exe` (the launcher sets the MSYS PATH so `head`/`mktemp` resolve), not `usr\bin\bash.exe`. Forward slashes keep `dirname "${BASH_SOURCE[0]}"` valid; hooks use BASH_SOURCE, not `$0`, and the behaviour is the same. Passing the path as one argv element handles paths with spaces. One known gap is not recorded: protect-files.sh:114-123 matches `*/.git/*` and similar against forward-slash paths only. Once the gate runs on Windows, a backslash `file_path` (`C:\p\.git\x`) may not match. Record this as an out-of-scope follow-up, not a fix in this cycle.
SCOPE:
  - Multi-engine coverage verified. Claude Code `settings.json` has no direct `.sh` command outside the runner. The omp bridge reaches `.sh` only through the runner (`pi.exec(node, [runner,…])`), and FR-006 adds the missing `translateExecResult` branch. Codex has no hook wiring. hook-process.mjs:81 is the only direct `.sh` spawn site. Event-order `spawnFailed` is sound on Node >=20 (package engines), where `'spawn'` exists.
  - In-proc `.mjs` gates (block-dangerous.mjs, sensitive-data-guard.mjs), timeouts/signals/overflow, real exit 2 and missing gate files all keep their current fail-closed behaviour under FR-004. The exit-2 `realBlock`/`lastFailedToVerdict` paths (runner :406-413, :651-668) are untouched.
YAGNI:
  - Once degrade is limited to win32, the POSIX EACCES integration test and the non-win32 remedy strings no longer serve a stated requirement. Remove them, or keep them reachable only through the documented `UKIT_HOOK_SHELL_PLATFORM` diagnostic override.

NOTES: The approach (resolver in hook-process.mjs, event-order spawn signal, runner classification) is technically sound for Windows. The one blocker is that degrade is not limited to the win32 bash-launcher path. Note: the planner and this reviewer both ran as claude-opus-5-5 (reviewer config `unic-smart`). The rule that the reviewer model must differ from the executor's applies to code review, not plan review.

### Round 1 findings applied — 2026-10-07 · planner · claude-opus-5-5
- BLOCKING (POSIX fail-open): `spawn-unavailable` now requires `viaBash` (resolver substituted the
  win32 bash launcher). POSIX and win32 direct spawns keep `error` → fail-closed exactly as 3.4.21.
  Removed SPEC journey 5, rewrote SPEC §2/§6 Security/§14 row 1 and PLAN §1/§3; dropped the
  non-win32 `fixText` and doctor remedy (doctor legacy-`error` detection is win32-only). TASK-002
  degrade tests now simulate win32 (ENOENT via nonexistent `UKIT_BASH_BIN`, EACCES via a 0o644
  launcher, `bash.exe not found` via resolver `null`); new POSIX regression TASK-002 #5
  (non-executable `protect-files.sh` → exit 2, `failureKind:'error'`, no warning). TASK-003 #8 is
  now a POSIX-unchanged regression.
- IMPORTANT (bare `bash` / cwd planting / WSL): `resolveWindowsBash` returns an absolute path or
  `null`; last resort is an absolute PATH/Path scan via `exists()` skipping System32, WindowsApps,
  empty and relative entries; relative `UKIT_BASH_BIN` ignored. `resolveHookCommand` returns
  `{ command, args, viaBash }`; runner does not spawn when `command === null` → `spawn-unavailable`
  (`bash.exe not found`) with the Windows remedy. Tests: TASK-001 #3-#7 (precedence, PATH scan
  order, System32/WindowsApps skipped, cwd/relative ignored, null), TASK-002 #14 (null → warning,
  planted cwd `bash.exe` not executed).
- minor (protect-files.sh backslash patterns): recorded as out-of-scope follow-up in §2 and queued in
  INDEX.md. Git-Bash `bin\bash.exe` choice confirmed (already the default candidate).
- Task count (4), file ownership and waves unchanged: wave 1 TASK-001/003/004, wave 2 TASK-002.

### Round 2 — 2026-10-07 · claude-opus-5-5
Status: Approved

COMPLETENESS:
  - none. All Round 1 findings are traced into SPEC (§2, §4, FR-001/003/004/007, §6 Security, §10, §14), PLAN (§1, §3, §4) and the tests: TASK-001 #3-#7, TASK-002 #1/#4/#5/#6/#7/#14, TASK-003 #8. The protect-files.sh backslash follow-up is recorded in PLAN §2 and SPEC §3.
CONSISTENCY:
  - (a) POSIX: verified. The degrade requires `viaBash`. `viaBash` is true only when the resolved platform is win32 and the path is `.sh`. Every other spawn keeps its spawn error as `error`, which fails closed. TASK-002 #5 checks this, and its acceptance requires #5 to pass both before and after the change. The `UKIT_HOOK_SHELL_PLATFORM` override is the only way to reach the degrade on POSIX. It needs control of the hook process env, which already means control of settings.json hook wiring, so it adds no new bypass.
  - (b) Resolver: verified. FR-001 returns `UKIT_BASH_BIN` only when it is absolute, and the PATH scan returns only absolute paths. Empty, relative and `.` entries are skipped, and so are System32 (compared case-insensitively, trailing `\` ignored) and `\Microsoft\WindowsApps`. The final fallback is `null`, never a bare `bash`. TASK-001 #5/#6 check this with spies.
  - minor: TASK-001 Interfaces (line 92) gives the signature `{ platform = env.UKIT_HOOK_SHELL_PLATFORM || process.platform, env = process.env, … }`. Copied verbatim, this throws `ReferenceError: Cannot access 'env' before initialization` (TDZ, confirmed with node) on every call that omits `platform`, and the runner always omits it. Declare `env` before `platform`. TASK-001 #8 and every TASK-002 test would catch the bug, so it is not blocking.
  - minor: PLAN §6 says "bash not found … (TASK-002 tests 1-4, 10-11)". That case is TASK-002 #14. The TASK-001 Discussion says "Fake child for test 9"; it is now #11.
  - minor: TASK-001 #11 allows `errorCode` to be `'EPIPE' or null`. SPEC FR-002 says `errorCode` = the error's `code`, so assert `'EPIPE'`.
  - minor: PLAN §5 is a subset of the task Verification Commands. TASK-003 adds `node --check src/core/hookChainDoctor.js` and `chain.test.js`; TASK-004 adds `staleVersionProse.test.js`. The task files are authoritative; nothing conflicts.
CLARITY:
  - minor: FR-007 excludes only `spawn-unavailable` from `gateFailures`. A legacy win32 `.sh` `error` row under 10 ms therefore gets both the launch remedy and the "real budget or path problem" advice. Excluding legacy launch-failure entries from `gateFailures` on win32 would keep that remedy accurate. Not blocking.
SCOPE:
  - none. Same 4 tasks, exclusive file ownership, waves unchanged (TASK-002 after TASK-001).
YAGNI:
  - none. The non-win32 `fixText` and the non-win32 doctor remedy were removed as requested.

NOTES: On POSIX, TASK-002 #14 (planted `<tmp>/bash.exe`) passes trivially because nothing there resolves a bare name from cwd. The real guard against cwd planting is TASK-001 #6. The planner and this reviewer are the same model; the rule that reviewer and executor models must differ applies to code review only.
