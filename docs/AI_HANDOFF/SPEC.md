# SPEC — C96: Windows `.sh` hook gates cannot launch → every Edit/Write/Bash denied

## 1. Problem and context

Multiple Windows users report that, with UKit installed, Claude Code denies 100% of Edit/Write/Bash
calls with `UKit hook chain broke before fail-closed gate(s) ran: stale-spec-guard.sh,
handoff-model-guard.sh, context-hardcap-gate.sh`. Reinstalling does not help. Telemetry on win32:
every `.sh` step `failureKind:"error"`, elapsedMs 1-6; every `.mjs` step `ok`. POSIX is unaffected.

Root cause (verified in source):
- `template_project/.claude/ukit/runtime/hook-chain-runner.mjs:311-333` runs `.mjs` steps in-proc
  (`runModuleStep`) and every other step via `runHookProcess({ command: scriptPath, args: [] })`.
- `template_project/.claude/ukit/runtime/hook-process.mjs:81` calls `spawn(command, args, …)`.
  Windows `CreateProcess` ignores shebangs, so a `.sh` path never launches → `'error'` event →
  `failureKind:'error'`, `code:1`.
- `FAIL_CLOSED_SCRIPTS` (runner :30-42) contains `protect-files.sh`, `stale-spec-guard.sh`,
  `handoff-model-guard.sh`, `context-hardcap-gate.sh`, `block-dangerous.sh`,
  `sensitive-data-guard.mjs`, `block-dangerous.mjs`. A gate with non-zero code breaks the chain
  (runner :389), `skippedFailClosed` becomes true (runner :411-413) and `--emit-verdict` exits 2
  (runner :628-640) → Claude Code denies the tool call. The Edit|Write chain starts with
  `protect-files.sh` (gate) so it can never pass; the Bash chain carries `handoff-model-guard.sh` +
  `context-hardcap-gate.sh`; the user is locked out of every mutating tool.

Direct `.sh` spawn-site sweep (grep of `spawn|spawnSync|execFile|exec(` across
`template_project/.claude/ukit/**`, `template_project/.claude/hooks/*.mjs`,
`template_project/.omp/**`, `template_project/.codex/**`, `src/**`):
- **Only one site spawns a `.sh` file directly:** `hook-process.mjs:81`, reached from
  `hook-chain-runner.mjs:320`.
- Claude Code: `template_project/.claude/settings.json` runs every hook as
  `node ".../hook-chain-runner.mjs" --emit-verdict - "<hook>.sh":N …` → goes through the runner.
- omp: `template_project/.omp/hooks/pre/ukit-bridge.js:600` runs `pi.exec(nodeExecutable,
  [runnerPath, payloadArg, ...scriptPaths])` (runner without `--emit-verdict`) → goes through
  the runner; `spawnSync` at :537 only probes `node --version`.
- Codex: `template_project/.codex/` ships only `README.md` + `settings.json`, with no hook
  wiring → no `.sh` spawn path.
- All other spawns target `node`/`git`/`ps`/`npm` (`route-task.mjs`, `sidecar-decision.mjs`,
  `stop-coordinator.mjs`, `execution-ledger.mjs`, `async-lock.mjs`, `self-improve-trigger.mjs`,
  `worktree-sweep.mjs`, `provision-worktree.mjs`, `src/core/update.js`, `src/core/agentRuntime/*`).

CRLF risk: `git ls-files --eol template_project/.claude/hooks/*.sh` reports `i/lf w/lf attr/`
(no attribute). There is no `.gitattributes` in the repo or in `template_project/`. The installer
copies bytes verbatim (no EOL conversion in `src/core/fileOps.js`/`applyPlan.js`), so the npm
payload is LF; CRLF can only appear when a user commits `.claude/` into their own repo with
`core.autocrlf=true` and checks it out on Windows — bash then fails on `\r`.

## 2. Goals

- On win32 every `.sh` hook step is launched as `<bash.exe> <script path with forward slashes>`,
  so gates evaluate and return their real verdicts (exit 0 pass / exit 2 block / decision JSON).
- POSIX command resolution AND failure classification are byte-for-byte unchanged:
  `spawn(scriptPath, [])`, and any spawn error (EACCES, ENOENT, …) stays `error` → fail-closed.
- On win32 ONLY, when the runner launched a `.sh` step through the resolved bash launcher
  (`viaBash: true`) and that launcher could not be found or could not start, the step no longer
  denies the whole chain: it is recorded as `failureKind:'spawn-unavailable'`, the chain keeps
  going, and a visible warning names the gate, the cause and the fix.
- Every other failure (timeout, signal, output-overflow, real non-zero exit, `.mjs` in-proc error,
  missing script file, `block-dangerous.sh`, any POSIX spawn error, any win32 direct spawn) keeps
  today's fail-closed behaviour exactly.
- `ukit doctor` flags `.sh` launch failures and prints the Windows remediation.
- `*.sh` stays LF in this repo and in installed `.claude/` trees.

## 3. Non-goals

- No version bump, no publish (orchestrator ships 3.4.22 after the cycle).
- No change to `.mjs` in-proc steps, chain budgets, `FAIL_CLOSED_SCRIPTS` membership, or the omp
  bridge's existing infra-failure policy.
- No rewrite of `.sh` hooks into `.mjs`.
- No use of WSL `bash.exe`: `%SystemRoot%\System32` and `…\Microsoft\WindowsApps` PATH entries are
  skipped by the resolver (FR-001); see §14.
- No fix for `protect-files.sh` matching only forward-slash patterns (`*/.git/*`, …) against a
  Windows backslash `file_path` (`C:\p\.git\x`) — out-of-scope follow-up (PLAN §2).
- No runtime CRLF stripping of `.sh` files.
- `docs/WORKLOG.md` C96 entry (orchestrator, Phase F).

## 4. User journeys

1. Windows + Git for Windows at the default path: user edits a file → runner resolves
   `C:\Program Files\Git\bin\bash.exe`, launches `bash.exe C:/proj/.claude/hooks/protect-files.sh`
   → gates run → Edit allowed (or denied with the gate's real reason).
2. Windows, Git installed per-user / custom path: `UKIT_BASH_BIN` or Claude Code's
   `CLAUDE_CODE_GIT_BASH_PATH` points to bash.exe → used; else `%LOCALAPPDATA%\Programs\Git\bin\bash.exe`;
   else the first absolute PATH entry (System32/WindowsApps skipped) holding `bash.exe`.
3. Windows without any bash: the resolver returns `null` (no spawn attempted, no cwd lookup) →
   `spawn-unavailable` (cause `bash.exe not found`); a configured launcher that fails to start
   (ENOENT/EACCES/…) is also `spawn-unavailable` → chain continues, `.mjs` gates still enforce,
   Edit proceeds; the user sees `UKit WARNING: hook protect-files.sh could not be launched
   (bash.exe not found) … Fix: install Git for Windows … or set UKIT_BASH_BIN …` (stderr +
   `systemMessage`). `ukit doctor` repeats the remedy.
4. POSIX normal operation AND POSIX failures (non-executable gate → EACCES, missing interpreter):
   identical to 3.4.21 — `error`, fail-closed, exit 2.
5. Any OS, gate script file missing from disk: unchanged — fail-closed (`error`), exit 2.

## 5. Functional requirements

- FR-001 (resolver): `hook-process.mjs` exports `resolveWindowsBash` and `resolveHookCommand`.
  - Given platform `win32` and a script path ending in `.sh` (case-insensitive)
  - When `resolveHookCommand(scriptPath, { platform, env, exists })` is called
  - Then it returns `{ command: resolveWindowsBash({ env, exists }), args: [toBashPath(scriptPath)], viaBash: true }`
    where `toBashPath` replaces every `\` with `/`. `command` is an absolute path string or `null`
    (no bash found) — NEVER a bare name, so Windows' cwd-first lookup of a bare `bash` (a
    `bash.exe` planted in the cloned repo, spawned with `cwd: projectRoot`) can never happen.
  - Candidate order for `resolveWindowsBash` (returns `string|null`; "absolute" =
    `path.win32.isAbsolute`):
    (1) `env.UKIT_BASH_BIN` if a non-empty absolute string — returned as-is, NO existence check (an
        explicit override that is wrong must surface as a spawn warning); a relative value is ignored;
    (2) `env.CLAUDE_CODE_GIT_BASH_PATH` if non-empty, absolute and `exists()` true;
    (3) `C:\Program Files\Git\bin\bash.exe`; (4) `C:\Program Files (x86)\Git\bin\bash.exe`;
    (5) `${env.LOCALAPPDATA}\Programs\Git\bin\bash.exe` when `env.LOCALAPPDATA` is a non-empty string;
    (6) PATH scan: entries of `env.PATH ?? env.Path ?? ''` split on `;`, in order; each entry is
        trimmed and stripped of surrounding `"`; SKIPPED when empty, not absolute, equal
        (case-insensitive, trailing `\` ignored) to `path.win32.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32')`
        (WSL launcher), or ending (case-insensitive) in `\Microsoft\WindowsApps` (WSL app alias);
        candidate = `path.win32.join(entry, 'bash.exe')`, taken when `exists()` true;
    (7) `null`.
    Candidates 2-6 are taken only when `exists(candidate)` returns true; an `exists` that throws
    counts as false.
  - Any other platform, or a non-`.sh` path on win32 → `{ command: scriptPath, args: [], viaBash: false }`
    (POSIX unchanged).
  - `platform` defaults to `env.UKIT_HOOK_SHELL_PLATFORM || process.platform` (diagnostic/test
    override; documented), `env` defaults to `process.env`, `exists` to `fs.existsSync`.
  - Error cases: `scriptPath` not a string → returns `{ command: String(scriptPath ?? ''), args: [], viaBash: false }`, never throws.
- FR-002 (spawn signal): `runHookProcess` result gains `spawnFailed: boolean` and
  `errorCode: string|null`; options gain `spawnImpl` (default `child_process.spawn`).
  - `spawnFailed === true` iff `spawnImpl` threw synchronously OR the child emitted `'error'`
    before it emitted `'spawn'`. `errorCode` = the error's `code` (e.g. `'ENOENT'`) or `null`.
  - An `'error'` after `'spawn'` → `spawnFailed:false`, `failureKind:'error'` (unchanged).
  - Existing fields (`code`, `signal`, `stdout`, `stderr`, `failureKind`, `elapsedMs`) and their
    values are unchanged for every path, including `code:1, failureKind:'error'` on spawn failure.
  - Spawn options add `windowsHide: true` (no-op on POSIX).
  - `SPAWN_UNAVAILABLE_CODES` exported: `ENOENT, EINVAL, EACCES, EPERM, ENOEXEC, EFTYPE`.
- FR-003 (runner uses resolver): the runner's non-`.mjs` branch calls
  `const { command, args, viaBash } = resolveHookCommand(scriptPath)`. When `command` is a string
  it is passed to `runHookProcess`; when `command === null` (win32, no bash found) the runner does
  NOT spawn and treats the step as a launch failure with cause `bash.exe not found` (FR-004).
  `.mjs` branch unchanged.
- FR-004 (spawn-unavailable classification — win32 bash-launcher path ONLY): in
  `hook-chain-runner.mjs` a step is `failureKind:'spawn-unavailable'` iff ALL hold:
  `viaBash === true` (the resolver swapped in a bash launcher — only possible on resolved platform
  win32 for a `.sh` path, i.e. `command !== scriptPath`); the launch failed — `command === null`
  OR (`result.spawnFailed === true` AND `SPAWN_UNAVAILABLE_CODES.has(result.errorCode)`);
  `fs.existsSync(scriptPath)` is true; `scriptName !== 'block-dangerous.sh'` (destructive-command
  gate never fails open — mirrors the bridge's `TIMEOUT_STAYS_CLOSED`).
  - Otherwise today's classification applies unchanged. In particular when `viaBash === false`
    (every POSIX step, every win32 non-`.sh` step) a spawn error is `failureKind:'error'`, code 1,
    and a FAIL_CLOSED member breaks the chain and exits 2 exactly as in 3.4.21. When
    `command === null` but the step does not qualify (file missing / `block-dangerous.sh`) the
    entry is `{ code: 1, failureKind: 'error', killed: false, stdout: '', stderr: 'UKit hook <name> could not be launched: bash.exe not found\n' }` (fail-closed).
  - Then the results entry is `{ scriptName, code: 0, stdout: '', stderr: <warning>, failureKind:
    'spawn-unavailable', killed: false, elapsedMs }`; the chain does NOT break; the per-step
    `recordHookTiming` row has `outcome:'spawn-unavailable'`; the chain row's `scripts[]` entry keeps
    `failClosed: FAIL_CLOSED_SCRIPTS.has(scriptName)` (truthful) and `code: 0`.
  - `<warning>` (exact template, single line + `\n`):
    `UKit WARNING: hook <scriptName> could not be launched (<cause>) and was SKIPPED — <gateText>. <fixText>`
    where `cause` = `result.errorCode` (e.g. `ENOENT`, `EACCES`) or `bash.exe not found` when
    `command === null`; `gateText` = `fail-closed gate NOT enforced` for a FAIL_CLOSED_SCRIPTS member
    else `advisory hook skipped`; `fixText` (single string — the path is win32-only) =
    `Fix: install Git for Windows (https://git-scm.com/download/win) or set UKIT_BASH_BIN to the full path of bash.exe.`
  - The taxonomy comment block gains `//   'spawn-unavailable' — <meaning>` so the existing
    taxonomy test regex sees it.
- FR-005 (`--emit-verdict` surfacing):
  - `spawn-unavailable` is NOT in `lastFailedToVerdict`; never counts toward `skippedFailClosed`.
  - Let `warnings` = concatenation of every `spawn-unavailable` entry's `stderr`, in chain order.
    When non-empty: (a) written to stderr exactly once (the final `else` branch must not replay
    `last.stderr` again when `last.failureKind === 'spawn-unavailable'`); (b) when the decision
    owner's JSON parses, `systemMessage` is set on that document (appended after `\n` if one already
    exists); (c) when the run will exit 0 and nothing else is written to stdout, stdout is exactly
    `JSON.stringify({ systemMessage: warnings.trimEnd() })`; (d) when stdout carries plain context
    text, stdout is left untouched (stderr only).
  - Exit code for a chain whose only non-ok steps are `spawn-unavailable` is 0. A later real
    block (exit 2 / deny decision) still wins with exit 2 / decision JSON.
- FR-006 (bridge, omp): `translateExecResult(scriptName, entry)` with
  `entry.failureKind === 'spawn-unavailable'` returns `{ block: false, warning, stdout: '', stderr }`
  where `warning` = `entry.stderr.trim()` when non-empty, else
  `${scriptName} could not be launched and was skipped (spawn-unavailable) — install Git for Windows or set UKIT_BASH_BIN.`
  `runScriptChain` already logs `verdict.warning` via `pi.logger.warn`. All other kinds unchanged.
- FR-007 (doctor): `inspectHookChainHealth({ projectRoot, now, platform = process.platform })`.
  - `'spawn-unavailable'` joins `FAILURE_OUTCOMES`.
  - For EVERY scanned chain row (before the `FAILURE_OUTCOMES` skip), each `scripts[]` entry whose
    `scriptName` ends with `.sh` and (`failureKind === 'spawn-unavailable'` [any platform — the
    runner only emits it from the win32 launcher path] OR (`platform === 'win32'` AND
    `failureKind === 'error'` AND `typeof elapsedMs === 'number'` AND `elapsedMs < 10`) [legacy
    pre-fix win32 rows]) is added to a `launchFailures` set. On non-win32 a fast `.sh` `error`
    is NOT a launch failure — it stays in the existing gate-failure escalation (POSIX unchanged).
  - `spawn-unavailable` entries are excluded from `gateFailures` (they get their own escalation).
  - When `launchFailures` is non-empty the result is a warning (`passed:false, failed:true,
    severity:'warning', remediationClass:'advisory'`) whose `detail` contains
    `.sh hook(s) could not be launched: <sorted names>` and whose `remedy` contains (single string;
    launch failures only arise on win32):
    `Windows cannot execute .sh hooks directly — install Git for Windows so C:\Program Files\Git\bin\bash.exe exists, or set UKIT_BASH_BIN to the full path of bash.exe, then restart the session.`
    If only `launchFailures` evidence exists (e.g. row outcome `exit-code`), the warning is still
    returned. Doctor exit code unaffected (advisory, as today).
- FR-008 (LF): root `.gitattributes` (new) and `template_project/.claude/.gitattributes` (new)
  contain the line `*.sh text eol=lf`; manifest item `claude-gitattributes`
  (`sourceTemplate: .claude/.gitattributes`, `targetPath: .claude/.gitattributes`,
  `mergeStrategy: skip`, `type: config`, `packs: [core]`, `enabledByDefault: true`) ships it.
- FR-009 (docs): CHANGELOG `## Unreleased (3.4.22)` entry (orchestrator renames it to
  `## 3.4.22 - 2026-10-07` at the bump — `releaseTruthfulness.test.js` pins the first versioned
  heading to package.json); `docs/UKIT_INTERNALS.md` +
  `template_project/docs/UKIT_INTERNALS.md` (kept byte-identical) taxonomy paragraph adds
  `spawn-unavailable` + the Windows launcher rule; `docs/INSTALL.md` Troubleshooting gains a
  `### Windows: every Edit/Write/Bash is denied by a UKit hook` subsection naming Git for Windows,
  `UKIT_BASH_BIN`, `ukit doctor`.

## 6. Fullstack scope

### Backend
- `template_project/.claude/ukit/runtime/hook-process.mjs` (FR-001, FR-002)
- `template_project/.claude/ukit/runtime/hook-chain-runner.mjs` (FR-003..FR-005)
- `template_project/.omp/hooks/pre/ukit-bridge.js` (FR-006)
- `src/core/hookChainDoctor.js` (FR-007); `src/cli/commands/doctor.js` unchanged (prints detail/remedy already)
### Database / schema / migrations
N/A — no database.
### API contract
N/A — no network API; the module contracts are in §8.
### Frontend UI and state
N/A — CLI/hook runtime only; user-visible text defined in FR-004/FR-006/FR-007.
### Integration
Claude Code settings.json → runner `--emit-verdict`; omp bridge → runner JSON; doctor ← telemetry
rows under `.ukit/storage/cache/hook-latency/`.
### Security and permissions
Fail-open is limited to "win32 bash-launcher path (`viaBash`) AND launcher not found or never
started (errno in the launcher class) AND script file present AND not block-dangerous.sh". On POSIX
nothing fails open: `chmod -x .claude/hooks/protect-files.sh` still yields `error` → exit 2 (no
one-command gate bypass). The win32 resolver never returns a bare name or a relative/cwd path
(binary planting) and skips WSL's System32/WindowsApps `bash.exe`. In-proc `.mjs` gates (`block-dangerous.mjs`,
`sensitive-data-guard.mjs`) are unaffected and keep enforcing on Windows without bash. A missing
gate file stays fail-closed (tamper/corrupt-install signal). Warnings never embed hook stdout.
### Performance
win32 resolution: ≤ 4 `existsSync` calls per `.sh` step when Git is at a default path, plus one per
eligible PATH entry otherwise; POSIX: zero added syscalls (the `existsSync(scriptPath)` check runs
only on the win32 launch-failure path).
### Observability / logging
Per-step telemetry outcome `spawn-unavailable`; chain row `outcome` = first non-ok kind; doctor
reads both. stderr + `systemMessage` warning on every affected invocation.
### Deployment and rollback
Ships in 3.4.22 via `ukit update` (runtime dir is a directory manifest item; new exports need no
manifest edit). Rollback = previous version. Orchestrator syncs installed twins after copy-back.

## 7. Data model

Telemetry `scripts[]` entry (unchanged keys): `{ scriptName, code, killed, failureKind,
elapsedMs, failClosed }`; new value `failureKind:'spawn-unavailable'` with `code:0, killed:false`.
`runHookProcess` result: `{ code, signal, stdout, stderr, failureKind, elapsedMs, spawnFailed,
errorCode }`.

## 8. API contract

```js
// hook-process.mjs
export const SPAWN_UNAVAILABLE_CODES; // Set<string>
export function toBashPath(p: string): string;
export function resolveWindowsBash({ env = process.env, exists = fs.existsSync } = {}): string | null;
export function resolveHookCommand(scriptPath: string,
  { platform, env = process.env, exists = fs.existsSync } = {}):
  { command: string | null, args: string[], viaBash: boolean };
export function runHookProcess({ command, args, input, deadlineMs, maxBuffer, cwd, env, graceMs,
  spawnImpl = spawn }): Promise<{ code, signal, stdout, stderr, failureKind, elapsedMs,
  spawnFailed: boolean, errorCode: string|null }>;
// hookChainDoctor.js
export async function inspectHookChainHealth({ projectRoot, now = Date.now(), platform = process.platform } = {});
// ukit-bridge.js (existing export, new branch)
export function translateExecResult(scriptName, execResult);
```

## 9. UI behavior

N/A — no UI. CLI copy is fixed in FR-004 (warning), FR-006 (bridge warning), FR-007 (doctor).

## 10. Edge cases

- Windows path with backslashes / mixed slashes / spaces (`C:\Users\A B\proj\.claude\hooks\x.sh`) → forward slashes, passed as one argv element (no shell quoting).
- `.SH` upper-case extension on win32 → treated as `.sh`.
- `UKIT_BASH_BIN` set to a nonexistent absolute path → spawn ENOENT → `spawn-unavailable` warning;
  set to a relative value (`bash.exe`) → ignored, resolution continues.
- `bash.exe` planted in the project root / cwd, or PATH containing `.`/relative entries → never used.
- PATH containing `C:\Windows\System32` (WSL launcher) or `…\Microsoft\WindowsApps` → skipped.
- No bash anywhere on win32 → resolver `null` → no spawn → `spawn-unavailable` (`bash.exe not found`).
- POSIX non-executable gate (EACCES) or missing interpreter → `error` → exit 2 (unchanged).
- `exists()` throwing (permissions) → candidate skipped.
- Spawn failure on a script that is missing on disk → stays `error` (fail-closed).
- `block-dangerous.sh` spawn failure → stays `error` (fail-closed).
- `'error'` emitted after `'spawn'` → not spawn-unavailable.
- Several unavailable steps in one chain → all named, chain order, stderr written once.
- Unavailable step followed by a gate that denies → exit 2 with the gate's reason.
- EMFILE/EAGAIN spawn errors (transient) → not in the code set → fail-closed as today.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| resolver + spawn signal | win32 candidates order, override (absolute only), PATH scan order, System32/WindowsApps skipped, cwd/relative bash ignored, `null` when none, path conversion, POSIX passthrough, sync throw, error-before-spawn, error-after-spawn, bash-launch `$0`/exit pass-through | `tests/hooks/hookProcessWindowsBash.test.js` (new) |
| runner | simulated win32 (`UKIT_HOOK_SHELL_PLATFORM=win32`): nonexistent `UKIT_BASH_BIN` (ENOENT) and non-executable `UKIT_BASH_BIN` (EACCES) degrade (exit 0 + warning + systemMessage), real bash pass-through, missing gate / block-dangerous.sh stay exit 2; POSIX regression: non-executable fail-closed gate → exit 2 (unchanged); timeout/real exit 2 still closed; telemetry rows | `tests/hooks/hookChainSpawnUnavailable.test.js` (new) |
| bridge + doctor | translateExecResult warning, regressions; doctor win32 spawn-unavailable / legacy-error boundary / POSIX fast error stays a gate failure | `tests/hooks/ompBridgeSpawnUnavailable.test.js` (new), `tests/cli/hookChainDoctor.test.js` |
| LF + manifest + docs | `.gitattributes` lines, manifest item, all template `.sh` indexed LF, INTERNALS twins identical | `tests/manifest/shellLfAttributes.test.js` (new) |

## 12. Acceptance criteria

- [ ] `npx vitest run tests/hooks/hookProcessWindowsBash.test.js tests/hooks/hookProcessTree.test.js` passes.
- [ ] `npx vitest run tests/hooks/hookChainSpawnUnavailable.test.js tests/hooks/hookChainFailureSurface.test.js tests/hooks/hookChainConsolidation.test.js tests/hooks/chainTelemetrySpawn.test.js tests/hooks/chainSessionEnd.test.js` passes.
- [ ] `npx vitest run tests/hooks/ompBridgeSpawnUnavailable.test.js tests/hooks/ompHookBridge.test.js tests/cli/hookChainDoctor.test.js` passes.
- [ ] `npx vitest run tests/manifest/` passes.
- [ ] Full `yarn test` green at the cycle boundary (orchestrator).

## 13. Migration / upgrade steps

1. `ukit update` → new runtime dir + bridge + `.claude/.gitattributes` (skip if present).
2. Windows users without Git at a default path set `UKIT_BASH_BIN` (documented in INSTALL.md).
No data migration; old telemetry rows with `error` stay readable (doctor's legacy rule).

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Degrade on all platforms or win32 only? | win32 bash-launcher path only (`viaBash`); POSIX and win32 direct spawns keep `error` → fail-closed | POSIX must stay unchanged; degrading there would make `chmod -x <gate>.sh` a one-command gate bypass (plan review round 1, BLOCKING) |
| Last-resort bash lookup | Absolute PATH scan with `exists()`, skipping System32/WindowsApps; `null` when none (→ `spawn-unavailable`) | A bare `bash` spawned with `cwd: projectRoot` is resolved cwd-first by libuv on Windows (binary planting) and may hit WSL |
| Missing gate file? | Stays fail-closed (`error`) | Missing file = tamper/corrupt install; keeps existing test `missing script in chain → fail-closed for gate scripts` |
| `block-dangerous.sh` launch failure? | Stays fail-closed | Mirrors bridge `TIMEOUT_STAYS_CLOSED` — destructive-command gate never fails open; live chains use `block-dangerous.mjs` anyway |
| Where does the resolver live? | Exported from `hook-process.mjs` (no new file) | A new runtime module statically imported by the runner would crash the runner on a partial update |
| Path form for Git Bash | Forward slashes (`C:/a/b/x.sh`) | `dirname` on a backslash path returns `.` → `HOOK_DIR` wrong; Git Bash accepts `C:/…` |
| Test simulation of win32 in the runner CLI | `UKIT_HOOK_SHELL_PLATFORM` env override read by `resolveHookCommand` only | Runner is a CLI subprocess; the override touches command resolution only, never group-kill semantics |
| `UKIT_BASH_BIN` existence check? | None — used verbatim when absolute; relative values ignored | A wrong explicit override must surface (spawn warning) instead of silently falling back; a relative value would reintroduce cwd lookup |
| WSL `bash` on PATH | Skipped (System32 + WindowsApps entries) | WSL cannot open `C:/…` paths (exit 127 → fail-closed); `UKIT_BASH_BIN` still overrides |
| protect-files.sh backslash paths | Out of scope (follow-up) | Gate patterns are forward-slash; fixing them is a separate gate change with its own tests |
| Visibility channel | stderr always + `systemMessage` when stdout is free or a decision JSON | Plain-text context stdout must stay plain text |
| Doctor platform source | `process.platform` (injectable) | Telemetry rows have no platform field; doctor runs on the same machine |

## 15. Review checklist

- [x] Mọi FR testable (có Given/When/Then hoặc command).
- [x] Mọi layer fullstack được cover hoặc ghi N/A có lý do.
- [x] Không còn instruction mơ hồ.
- [x] Dependencies giữa các phần đã ghi rõ (TASK-002 consumes TASK-001 exports).
- [x] Legacy/unfinished work từ Phase 0 sweep đã được tính vào (INDEX queued items → PLAN §2 out-of-scope).
