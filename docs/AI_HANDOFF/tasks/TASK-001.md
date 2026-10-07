# TASK-001 — hook-process.mjs: Windows bash resolver + reliable spawn-failure signal

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-001 row), §3 (Resolver), §4, §5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1, §5 FR-001, FR-002, §8, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Give the hook runtime a pure, injectable way to launch `.sh` hooks through Git Bash on win32
(POSIX unchanged) and make `runHookProcess` report — from child event order, never from timing —
whether the process was ever started (`spawnFailed`, `errorCode`). No behaviour change for any
existing caller.

## Target Files

- `template_project/.claude/ukit/runtime/hook-process.mjs` — add `import fs from 'node:fs'` and
  `import path from 'node:path'` (use `path.win32` for all Windows path logic); export
  `SPAWN_UNAVAILABLE_CODES`, `toBashPath`, `resolveWindowsBash` (returns absolute path or `null`,
  PATH scan per SPEC FR-001 (6), never a bare `'bash'`), `resolveHookCommand` (returns
  `{ command, args, viaBash }`); add
  `spawnImpl = spawn` option, `windowsHide: true` spawn option, `'spawn'` event tracking, and
  `spawnFailed` / `errorCode` on every resolved result (sync-throw branch at :89-98 and `finish()`
  at :121-150). Update the header contract comment (:20-27).
- `tests/hooks/hookProcessWindowsBash.test.js` (new) — tests below.

Post copy-back sync (orchestrator, gitignored installed twin — `cp` then `cmp`):
`.claude/ukit/runtime/hook-process.mjs`.

## Progress

- 2026-10-07T12:31:00 · milestone: resolver+spawn-signal GREEN · last-green: hookProcessWindowsBash 14/14, hookProcessTree 7/7, liveness 57/57 · files: template_project/.claude/ukit/runtime/hook-process.mjs, tests/hooks/hookProcessWindowsBash.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `win32 .sh resolves to default Git bash with forward-slash path` | `resolveHookCommand('C:\\proj\\.claude\\hooks\\protect-files.sh', { platform: 'win32', env: {}, exists: (p) => p === 'C:\\Program Files\\Git\\bin\\bash.exe' })` deep-equals `{ command: 'C:\\Program Files\\Git\\bin\\bash.exe', args: ['C:/proj/.claude/hooks/protect-files.sh'], viaBash: true }` | injected `exists` |
| 2 | unit (happy) | `POSIX platforms spawn the script directly` | for `platform` `'darwin'` and `'linux'`: `{ command: '/p/.claude/hooks/x.sh', args: [], viaBash: false }`; `exists` spy call count `0` | `vi.fn()` exists |
| 3 | edge (precedence) | `absolute UKIT_BASH_BIN wins verbatim; relative is ignored; CLAUDE_CODE_GIT_BASH_PATH only when it exists` | (a) env `{ UKIT_BASH_BIN: 'D:\\tools\\bash.exe', CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe' }`, `exists: () => false` → `resolveWindowsBash` returns `'D:\\tools\\bash.exe'`; (b) env `{ UKIT_BASH_BIN: 'bash.exe', CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe' }`, `exists: (p) => p === 'E:\\g\\bash.exe'` → `'E:\\g\\bash.exe'`; (c) env `{ CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe' }`, `exists: () => false` → `null` | injected env/exists |
| 4 | edge (ordering) | `probe order: CLAUDE_CODE_GIT_BASH_PATH, Program Files, Program Files (x86), LOCALAPPDATA, then PATH entries in order` | `exists` spy receives exactly `['E:\\g\\bash.exe', 'C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe', 'C:\\Users\\u\\AppData\\Local\\Programs\\Git\\bin\\bash.exe', 'D:\\a\\bash.exe', 'D:\\b\\bash.exe']`; result `null`; without `LOCALAPPDATA` the 4th probe is absent | env `{ CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local', PATH: 'D:\\a;D:\\b' }`, `exists: () => false` |
| 5 | edge (security — WSL skip) | `PATH scan skips System32, WindowsApps, empty and relative entries` | env `{ SystemRoot: 'C:\\Windows', Path: 'C:\\WINDOWS\\system32\\;C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps;.;;tools\\bin;"D:\\msys64\\usr\\bin"' }`, `exists = vi.fn((p) => !p.startsWith('C:\\Program Files'))` (every candidate "exists" except the Git defaults) → returns `'D:\\msys64\\usr\\bin\\bash.exe'`; spy was never called with a System32, WindowsApps, `.`-relative or `tools\\…` candidate | injected |
| 6 | edge (security — cwd planting / none found) | `a cwd or relative bash.exe is never returned; nothing found → null` | env `{ PATH: '.;bin' }`, `exists: (p) => !path.win32.isAbsolute(p) \|\| p === 'bash.exe'` → `resolveWindowsBash` returns `null`; `resolveHookCommand('C:\\p\\.claude\\hooks\\x.sh', { platform: 'win32', env: { PATH: '.;bin' }, exists: same })` → `{ command: null, args: ['C:/p/.claude/hooks/x.sh'], viaBash: true }`; returned command is never the bare string `'bash'` | injected |
| 7 | edge (malformed input) | `throwing exists, non-.sh, upper-case .SH, non-string path never throw` | `exists` that throws → `resolveWindowsBash({ env: { PATH: 'D:\\a' }, exists })` returns `null`; win32 `'C:\\h\\hook.js'` → `{ command: 'C:\\h\\hook.js', args: [], viaBash: false }`; win32 `'C:\\h\\GATE.SH'` → `viaBash: true`, args `['C:/h/GATE.SH']`; `resolveHookCommand(undefined, { platform: 'win32' })` → `{ command: '', args: [], viaBash: false }` | injected |
| 8 | unit | `UKIT_HOOK_SHELL_PLATFORM env selects the platform when none is passed` | `resolveHookCommand('C:\\a\\b.sh', { env: { UKIT_HOOK_SHELL_PLATFORM: 'win32', UKIT_BASH_BIN: '/bin/bash' } })` → `{ command: '/bin/bash', args: ['C:/a/b.sh'], viaBash: true }`; with `env: {}` on this POSIX host → `{ command: 'C:\\a\\b.sh', args: [], viaBash: false }` | none |
| 9 | edge (sync throw) | `spawnImpl that throws synchronously reports spawnFailed` | `runHookProcess({ command: 'x', spawnImpl: () => { throw Object.assign(new Error('bad'), { code: 'EINVAL' }); } })` resolves `{ code: 1, failureKind: 'error', spawnFailed: true, errorCode: 'EINVAL' }` | none |
| 10 | edge (real ENOENT) | `nonexistent launcher binary reports spawnFailed ENOENT` | `runHookProcess({ command: path.join(tmp, 'no-such-bash'), args: ['x.sh'] })` → `spawnFailed: true`, `errorCode: 'ENOENT'`, `failureKind: 'error'`, `code: 1` | tmp dir |
| 11 | edge (event ordering) | `'error' after 'spawn' is NOT a spawn failure` | fake child (EventEmitter + PassThrough stdio, `pid: 4242`) emits `'spawn'` then `'error'` (code `'EPIPE'`) → `spawnFailed: false`, `errorCode: 'EPIPE'` or `null` (pick one, assert it), `failureKind: 'error'` | fake `spawnImpl` |
| 12 | unit (happy, regression) | `normal exit keeps the legacy result shape` | executable script `printf ok; exit 0` → `{ code: 0, stdout: 'ok', failureKind: 'none', spawnFailed: false, errorCode: null }` | tmp script mode `0o755` |
| 13 | integration (bash launcher form) | `bash-launched non-executable script keeps $0/HOOK_DIR and exit code` | script `tmp/hooks/gate.sh` mode `0o644` body `HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"; printf '%s' "$HOOK_DIR"; exit 2`; `runHookProcess({ command: 'bash', args: [toBashPath(script)] })` → `code: 2`, `stdout === fs.realpathSync(tmp/hooks)`, `failureKind: 'none'`, `spawnFailed: false` | tmp dir |
| 14 | unit | `SPAWN_UNAVAILABLE_CODES is exactly the launcher-failure class` | `[...SPAWN_UNAVAILABLE_CODES].sort()` equals `['EACCES','EFTYPE','EINVAL','ENOENT','ENOEXEC','EPERM']`; does not contain `'EMFILE'`/`'EAGAIN'` | none |

## Test Files

- `tests/hooks/hookProcessWindowsBash.test.js` (new) — vitest; import from
  `../../template_project/.claude/ukit/runtime/hook-process.mjs` exactly like
  `tests/hooks/hookProcessTree.test.js` does; register temp dirs and clean them in `afterEach`.

## Verification Commands

No lint/typecheck script exists in `package.json`; `node --check` is the syntax gate.

```bash
node --check template_project/.claude/ukit/runtime/hook-process.mjs
yarn test tests/hooks/hookProcessWindowsBash.test.js tests/hooks/hookProcessTree.test.js tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js
```

## Acceptance Criteria

- [ ] All 14 tests pass; tests 1-9, 11, 14 fail (RED) against the pre-change file.
- [ ] `resolveWindowsBash` can only return an absolute path or `null` — no code path returns a bare or relative name.
- [ ] `tests/hooks/hookProcessTree.test.js` and the two liveness suites stay green (no legacy field changed).
- [ ] POSIX code path calls `spawn(scriptPath, [], …)` with identical options except the added `windowsHide: true`.
- [ ] Header contract comment documents `spawnFailed`, `errorCode`, `spawnImpl`, and `UKIT_HOOK_SHELL_PLATFORM`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- none

## Interfaces

- Consumes: (none)
- Produces (TASK-002 imports these exact names from `./hook-process.mjs`):
  - `export const SPAWN_UNAVAILABLE_CODES: Set<string>` = `ENOENT, EINVAL, EACCES, EPERM, ENOEXEC, EFTYPE`
  - `export function toBashPath(p: string): string` — replaces every `\` with `/`
  - `export function resolveWindowsBash({ env = process.env, exists = fs.existsSync } = {}): string | null`
  - `export function resolveHookCommand(scriptPath, { env = process.env, platform = env.UKIT_HOOK_SHELL_PLATFORM || process.platform, exists = fs.existsSync } = {}): { command: string | null, args: string[], viaBash: boolean }` — `viaBash === true` only for resolved platform `win32` + `.sh` path; `command === null` only when `viaBash` and no bash was found.
  - `runHookProcess({ …existing, spawnImpl = spawn })` → `Promise<{ code, signal, stdout, stderr, failureKind, elapsedMs, spawnFailed: boolean, errorCode: string|null }>`

---

## Discussion

### 2026-10-07 · planner · claude-opus-5-5
- `spawnFailed` must come from event order: set a `spawned = true` flag in a `child.once('spawn')`
  listener (Node ≥ 15.1; engines is `>=20`); in the `'error'` handler `spawnFailed = !spawned`.
  The sync-throw branch sets `spawnFailed: true, errorCode: err?.code ?? null`.
- `GROUP_KILL_SUPPORTED` stays bound to the real `process.platform`; `UKIT_HOOK_SHELL_PLATFORM`
  affects `resolveHookCommand` only.
- Forward slashes are mandatory: `dirname "C:\a\b\x.sh"` is `.` in bash, so every hook's `HOOK_DIR`
  would resolve to the runner cwd.
- Fake child for test 9: needs `stdin/stdout/stderr` (PassThrough), `pid`, `exitCode: null`,
  `signalCode: null`, `kill()`; emit events on `process.nextTick` after `runHookProcess` attaches listeners.

### 2026-10-07 · planner · claude-opus-5-5 — task-budget dismissal
- Validator `VERDICT: needs_breakdown` dismissed: 12 test cases > maxTestCases: the resolver is pure (8 of 12 are sub-ms unit asserts on one function family) and the cycle is capped at 4 tasks by the caller; splitting resolver vs spawn-signal would put both halves in the same single file (same-file chain, no wave gain).

### 2026-10-07 · planner · claude-opus-5-5 — plan review round 1 applied
- IMPORTANT finding applied: no bare `'bash'` fallback (Windows libuv resolves a bare name in the
  child cwd = projectRoot first → binary planting). Last resort is an absolute PATH scan that skips
  System32/WindowsApps (WSL) and relative/empty entries; nothing found → `null` (the runner turns
  that into `spawn-unavailable`, TASK-002). Relative `UKIT_BASH_BIN` is ignored for the same reason.
- `viaBash` added to the resolver result so TASK-002 can restrict the degrade to the win32 launcher path.
- Validator now counts 14 test cases; dismissal above still applies (one pure function family + the
  spawn signal in one file; the 4 added cases are the security cases the review requested).

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-5-5
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- Status: DONE
- Note: the `env` option is declared before `platform` in the `resolveHookCommand` params (no TDZ). Test 11 asserts `errorCode === 'EPIPE'`. Test 13 fixture uses `fs.realpathSync` on the temp root (macOS `/var` -> `/private/var`; bash `pwd` is logical). The worktree has a gitignored `node_modules` symlink to the main checkout (not committed). POSIX spawn options are unchanged except for the added `windowsHide: true`.

### RED_OUTPUT
Command: `yarn test tests/hooks/hookProcessWindowsBash.test.js` against the pre-change `hook-process.mjs` (tests written first):
```
 FAIL  ... > runHookProcess spawn-failure signal > bash-launched non-executable script keeps $0/HOOK_DIR and exit code
TypeError: toBashPath is not a function
 FAIL  ... > SPAWN_UNAVAILABLE_CODES is exactly the launcher-failure class
TypeError: SPAWN_UNAVAILABLE_CODES is not iterable
 FAIL  ... > normal exit keeps the legacy result shape
-   "spawnFailed": false,   (missing field)
 Test Files  1 failed (1)
      Tests  14 failed (14)
     Errors  1 error   (fake-child 'error' emitted with no listener: spawnImpl option not yet supported)
```
All 14 failed: tests 1-9, 11, 14 for missing exports or the missing spawnImpl option; 10, 12, 13 for missing spawnFailed/errorCode/toBashPath.

### Verification Output
```
$ node --check template_project/.claude/ukit/runtime/hook-process.mjs
(exit 0)
$ yarn test tests/hooks/hookProcessWindowsBash.test.js tests/hooks/hookProcessTree.test.js tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js
 RUN  v2.1.9 .../.worktrees/task-001
 ✓ tests/liveness/classifyHang.test.js (37 tests) 7ms
 ✓ tests/liveness/hangScenarios.test.js (20 tests) 5897ms
 ✓ tests/hooks/hookProcessTree.test.js (7 tests) 16852ms
 ✓ tests/hooks/hookProcessWindowsBash.test.js (14 tests) 121ms
 Test Files  4 passed (4)
      Tests  78 passed (78)
```
