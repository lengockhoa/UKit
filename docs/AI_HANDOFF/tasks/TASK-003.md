# TASK-003 — Chained `.sh` hooks: runner owns telemetry, no per-step `--finish` spawn (BUG-3)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-003 row), §3 (BUG-3), §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 (BUG-3 evidence), §5 FR-003, §6 Integration/Observability, §8, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Every `.sh` hook sources `hook-telemetry.sh`, which arms unconditionally (`UKIT_TEL_ARMED=1`,
line 23); on EXIT `hook-input.sh:332` calls `ukit_hook_telemetry_finish`, spawning
`node hook-telemetry.mjs --finish` plus a `( sleep; kill )` watchdog. Inside a chain the runner
already times each step but only records `.mjs` steps (`hook-chain-runner.mjs:353-367`).
Measured on the PreToolUse `Edit|Write` chain: 12 node spawns of which 6 are `--finish`, plus 12
`sleep` and 6 `mktemp` processes (~20 ms node start-up each). Make the runner the single
telemetry owner for chained `.sh` steps; direct (non-runner) invocations stay unchanged.

## Target Files

- `template_project/.claude/ukit/runtime/hook-chain-runner.mjs` — `stepEnv` (:292-299) always includes `UKIT_HOOK_TELEMETRY_BY_RUNNER: '1'` (both `--emit-verdict` and chain-marker modes; `UKIT_HOOK_CHAIN_RUNNER` logic untouched); the `recordHookTiming(...)` call at :356-367 runs for every step (drop the `scriptPath.endsWith('.mjs')` condition) with the same arguments; update the TASK-001 (FR-003) comment above it.
- `template_project/.claude/ukit/runtime/hook-telemetry.sh` — when `${UKIT_HOOK_TELEMETRY_BY_RUNNER:-}` is `1`: set `UKIT_TEL_ARMED=0` instead of `1`; `ukit_hook_telemetry_arm` and `ukit_hook_telemetry_finish` return 0 immediately when `UKIT_TEL_ARMED != 1` (no `mktemp`, no `node`, no `sleep`). Header comment documents the marker.
- `tests/hooks/chainTelemetrySpawn.test.js` (new).

Copy-only, not source edits (gitignored installed twins): `.claude/ukit/runtime/hook-chain-runner.mjs`, `.claude/ukit/runtime/hook-telemetry.sh`.

Conditional (only if an assertion encodes the superseded "`.sh` writes its own row inside a chain" behaviour, with a one-line Discussion note per change): `tests/hooks/chainTelemetryRowShape.test.js`, `tests/hooks/hookStageTiming.test.js`, `tests/hooks/hookChainModuleSteps.test.js`. No other task touches these files.

## Progress

- 2026-10-06T23:13:00 · milestone: RED tests · last-green: none · files: tests/hooks/chainTelemetrySpawn.test.js · drift: none
- 2026-10-06T23:16:00 · milestone: GREEN runner owns chained telemetry · last-green: tests/hooks/chainTelemetrySpawn.test.js 7/7 · files: template_project/.claude/ukit/runtime/hook-chain-runner.mjs, template_project/.claude/ukit/runtime/hook-telemetry.sh, tests/hooks/chainTelemetrySpawn.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `a chained .sh step spawns no hook-telemetry --finish and gets exactly one runner row` | spawn log contains **0** lines with `hook-telemetry.mjs --finish`; `<project>/.ukit/storage/cache/hook-latency/<session>.jsonl` has exactly 1 row with `hook === 'probe-hook.sh'`; RED on pre-fix code (1 `--finish` line) | tmp project staged like `hookTelemetryWiring.test.js` `stageHook` (copy `template_project/.claude/ukit/runtime` tree); `probe-hook.sh` sources `hook-input.sh` + `hook-telemetry.sh` and exits 0; a `node` shim dir prepended to `PATH` that appends `"$@"` to a log file then `exec`s `process.execPath`; run `node hook-chain-runner.mjs --emit-verdict - probe-hook.sh` with a payload `{session_id, hook_event_name:'PreToolUse', tool_name:'Edit'}` |
| 2 | unit (happy, direct) | `the same .sh invoked directly (no runner) still writes exactly one --finish row` | spawn log has 1 `--finish` line; 1 row with `hook === 'probe-hook.sh'` | same fixture, `bash probe-hook.sh` without the marker |
| 3 | edge (env value) | `UKIT_HOOK_TELEMETRY_BY_RUNNER=0 or empty leaves a direct hook armed` | 1 `--finish` line, 1 row in each case | direct run with `UKIT_HOOK_TELEMETRY_BY_RUNNER=0`, then `=''` |
| 4 | edge (verdict parity) | `chain verdict, stdout and exit code are byte-identical to the pre-fix contract for a denying .sh step` | a step printing a `hookSpecificOutput` deny JSON and exiting 0 → runner stdout deep-equals the expected deny envelope and exit code 0; plus a step exiting 2 → same exit/stdout as today | two probe scripts in the same chain fixture |
| 5 | edge (both modes) | `marker is exported in chain-marker mode too (no --emit-verdict)` | 0 `--finish` lines; 1 runner row; `UKIT_HOOK_CHAIN_RUNNER` is still `1` in that mode and **absent** under `--emit-verdict` (probe step echoes both vars to a file) | fixture of case 1 run without `--emit-verdict` |
| 6 | edge (advisory failure) | `unwritable hook-latency dir leaves chain verdict and exit code unchanged` | exit code and stdout equal the writable run | `chmod 0o555` on `.ukit/storage/cache` (restore in `afterEach`) |

## Test Files

- `tests/hooks/chainTelemetrySpawn.test.js` (new) — reuse the `makeTmpDir`/`stageHook`/`afterEach` cleanup pattern from `tests/hooks/hookTelemetryWiring.test.js` (vitest, `node:child_process` spawn, `process.cwd()` as repo root).

## Verification Commands

```bash
yarn vitest run tests/hooks/chainTelemetrySpawn.test.js tests/hooks/hookTelemetry.test.js tests/hooks/hookTelemetryWiring.test.js tests/hooks/chainTelemetryRowShape.test.js tests/hooks/hookStageTiming.test.js tests/hooks/hookChainModuleSteps.test.js tests/hooks/hookChainConsolidation.test.js tests/hooks/hookChainRunnerExit.test.js tests/cli/hookChainDoctor.test.js tests/core/observability/ingest.test.js tests/handoff/cycle42/perfFindings.test.js tests/hooks/ompHookBridge.test.js
for f in hook-chain-runner.mjs hook-telemetry.sh; do cp template_project/.claude/ukit/runtime/$f .claude/ukit/runtime/$f && cmp template_project/.claude/ukit/runtime/$f .claude/ukit/runtime/$f || exit 1; done
```

No lint/typecheck script exists in `package.json` (stated, not omitted).

## Acceptance Criteria

- [ ] All Test Cases pass; case 1 RED output on pre-fix code captured in the Executor Report.
- [ ] Probe of the real PreToolUse `Edit|Write` chain (shim `node` on PATH, as in case 1) shows 0 `--finish` spawns (was 6) — counts recorded in the Executor Report.
- [ ] No change to any step's stdout, exit code or permission decision; `UKIT_HOOK_CHAIN_RUNNER` behaviour unchanged.
- [ ] Direct hook invocation (Codex direct hooks, debug runs) writes exactly the same row as before.
- [ ] Installed twins `cmp` exit 0.

## Dependencies

- none

## Interfaces

- Consumes: existing `recordHookTiming({ sessionId, event, tool, hook, elapsedMs, stageMs, outcome, toolUseId, ts, projectRoot, maxBytes })` exported by `template_project/.claude/ukit/runtime/hook-telemetry.mjs:331` (TASK-002 edits that file's sweep only; this task must NOT edit `hook-telemetry.mjs`).
- Produces: env contract `UKIT_HOOK_TELEMETRY_BY_RUNNER=1` on every runner child; hook-latency rows for `.sh` steps written by the runner with `hook = <basename incl. .sh>`.

---

## Discussion

### 2026-10-06 · planner · claude-opus-5-5
- Marker is deliberately separate from `UKIT_HOOK_CHAIN_RUNNER` (that one selects the omp ask+exit-2 contract and is withheld under `--emit-verdict`, `hook-chain-runner.mjs:294-298`).
- Hooks with their own telemetry branches (`session-episode.sh:52-56`, `reinject-context.sh:21-25`, `auto-prune-bash.sh:21-25`) test `UKIT_TEL_ARMED = "1"`, so setting it to `0` disables them consistently — no edits needed there; confirm with `grep -rn UKIT_TEL_ARMED template_project/.claude`.
- `src/core/hookChainDoctor.js` reads only `hook === 'hook-chain-runner'` rows (unchanged); `src/core/observability/adapters/ingest.js` adapts every row (shape unchanged) — verified by the listed suites.
- Budget note: the validator counts 3 target files. If a conditional existing-test update is needed, the touched count rises above 3; that is accepted (the edits only re-point assertions to the new single-owner contract) and is the documented dismissal for this task.
- Row semantics: the runner's `elapsedMs` for a `.sh` step includes bash start-up (the real per-step chain cost). Accepted in PLAN §3.


## Executor Report
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: (pre-fix code; discriminator = `--finish` spawn count 1 -> expected 0, rows filtered by `hook`)
```
yarn run v1.22.22
$ /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003/node_modules/.bin/vitest run tests/hooks/chainTelemetrySpawn.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-003
 ❯ tests/hooks/chainTelemetrySpawn.test.js (7 tests | 2 failed) 4311ms
   × chained .sh telemetry ownership (BUG-3) > a chained .sh step spawns no hook-telemetry --finish and gets exactly one runner row 530ms
     → expected 1 to be +0 // Object.is equality
   ✓ chained .sh telemetry ownership (BUG-3) > the same .sh invoked directly (no runner) still writes exactly one --finish row 374ms
   ✓ chained .sh telemetry ownership (BUG-3) > UKIT_HOOK_TELEMETRY_BY_RUNNER="0" leaves a direct hook armed 334ms
   ✓ chained .sh telemetry ownership (BUG-3) > UKIT_HOOK_TELEMETRY_BY_RUNNER="" leaves a direct hook armed 367ms
   ✓ chained .sh telemetry ownership (BUG-3) > chain verdict, stdout and exit code are byte-identical to the pre-fix contract for a denying .sh step 1023ms
   × chained .sh telemetry ownership (BUG-3) > marker is exported in chain-marker mode too (no --emit-verdict) 651ms
     → expected 'chain=1 by=' to be 'chain=1 by=1' // Object.is equality
   ✓ chained .sh telemetry ownership (BUG-3) > unwritable hook-latency dir leaves chain verdict and exit code unchanged 1031ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/hooks/chainTelemetrySpawn.test.js > chained .sh telemetry ownership (BUG-3) > a chained .sh step spawns no hook-telemetry --finish and gets exactly one runner row
AssertionError: expected 1 to be +0 // Object.is equality
- Expected
+ Received
- 0
+ 1
 ❯ tests/hooks/chainTelemetrySpawn.test.js:137:28
    135|     const res = runChain(p, [probe]);
    136|     expect(res.status).toBe(0);
    137|     expect(finishCount(p)).toBe(0);
       |                            ^
    138|     const rows = rowsFor(p, 'probe-hook.sh');
    139|     expect(rows).toHaveLength(1);
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯
 FAIL  tests/hooks/chainTelemetrySpawn.test.js > chained .sh telemetry ownership (BUG-3) > marker is exported in chain-marker mode too (no --emit-verdict)
AssertionError: expected 'chain=1 by=' to be 'chain=1 by=1' // Object.is equality
Expected: "chain=1 by=1"
Received: "chain=1 by="
 ❯ tests/hooks/chainTelemetrySpawn.test.js:197:53
    195|     const res = runChain(p, [probe], { emitVerdict: false });
    196|     expect(res.status).toBe(0);
    197|     expect(fs.readFileSync(envFile, 'utf8').trim()).toBe('chain=1 by=1…
       |                                                     ^
    198|     expect(finishCount(p)).toBe(0);
    199|     expect(rowsFor(p, 'probe-hook.sh')).toHaveLength(1);
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/2]⎯
 Test Files  1 failed (1)
      Tests  2 failed | 5 passed (7)
   Start at  23:13:50
   Duration  4.43s (transform 11ms, setup 0ms, collect 10ms, tests 4.31s, environment 0ms, prepare 24ms)
error Command failed with exit code 1.
info Visit https://yarnpkg.com/en/docs/cli/run for documentation about this command.
```
Verification Output: (all run inside the worktree `.worktrees/task-003`; twins `.claude/settings.json`, `.omp/hooks/pre/ukit-bridge.js` and `.claude/ukit/runtime/*` were staged as ignored untracked copies for the parity tests)
```
kit/storage/config.json (not recommended).
Never repeat or guess the detected value in your reply. Ask the user instead.
BLOCKED (sensitive data): 1 potential secret(s) detected. Nothing was sent to the AI.
  - OpenAI/Anthropic-style API key in prompt: (value withheld)
Detection is format-true only: a match must itself be a vendor-formatted key,
a private key block, a JWT, or a credentials file. Code, prose, hashes and
encoded blobs are not blocked. To proceed, the USER can choose one of:
  1. Redact the secret (placeholder like <API_KEY>) and retry.
  2. Approve it explicitly: add the full sha256 (shasum -a 256 of the value) or the file path
     to .ukit/storage/security/allowlist.json — that file is protected from AI edits.
  3. Disable the gate: security.sensitiveDataGate=false in .ukit/storage/config.json (not recommended).
Never repeat or guess the detected value in your reply. Ask the user instead.
 ✓ tests/hooks/hookTelemetry.test.js (21 tests) 1302ms
 ✓ tests/hooks/hookTelemetryWiring.test.js (5 tests) 4588ms
   ✓ no-staging telemetry wiring (TASK-009 / O1) > happy: each of the four hooks writes exactly one telemetry row naming its basename 701ms
   ✓ no-staging telemetry wiring (TASK-009 / O1) > edge: a broken telemetry dir leaves hook exit code and stdout identical to the unarmed run 1283ms
   ✓ no-staging telemetry wiring (TASK-009 / O1) > edge: a tree without hook-telemetry.sh leaves the hook silently unarmed 1389ms
   ✓ no-staging telemetry wiring (TASK-009 / O1) > regression: the gate-first fast path still short-circuits before arming 540ms
   ✓ no-staging telemetry wiring (TASK-009 / O1) > regression: all four hooks keep their always-exit-0 posture and emit no decision 675ms
 ✓ tests/hooks/ompHookBridge.test.js (123 tests) 5912ms
   ✓ TASK-018: output overflow taxonomy and chain ceiling > edge: six children near the per-child limit stop at the explicit global ceiling, not n x child 1531ms
   ✓ TASK-018: output overflow taxonomy and chain ceiling > happy (real runner): a fast six-script chain keeps order, ok kinds, and the 16s ceiling budget 1223ms
   ✓ TASK-018: output overflow taxonomy and chain ceiling > review finding 1: a configured long chain budget raises the bridge exec timeout too, so the runner is never killed mid-chain 1658ms
   ✓ TASK-031: OMP bridge payload transport — O(1) critical path and classified integrity > regression: a request with thousands of stale payload files never synchronously scans the payloads directory 301ms
 ✓ tests/hooks/hookStageTiming.test.js (6 tests) 2029ms
   ✓ chain rows carry the stdin-stage split (O3) > edge: stdinStageMs never exceeds the row elapsedMs on a held-open producer 1465ms
   ✓ chain rows carry the stdin-stage split (O3) > edge: a chain that never reads stdin carries no stage field at all 342ms
 ✓ tests/hooks/hookChainConsolidation.test.js (19 tests) 7476ms
   ✓ hook-chain-runner :N per-script timeout suffix > parses script:N and uses N*1000 as that child budget 490ms
   ✓ hook-chain-runner :N per-script timeout suffix > honors a small :N budget by killing an over-running child 1038ms
   ✓ hook-chain-runner --emit-verdict mode > replays every script stdout in order and exits 0 342ms
   ✓ hook-chain-runner --emit-verdict mode > exit-2 child propagates stderr and exit code 2 484ms
   ✓ hook-chain-runner --emit-verdict mode > killed fail-closed script exits 2 (fail closed), not 0 1032ms
   ✓ hook-chain-runner --emit-verdict mode > killed non-fail-closed script exits 0 (fail open) 1039ms
   ✓ hook-chain-runner decision short-circuit (B1) > decision short-circuit past an unrun fail-closed gate stays exit 0 381ms
   ✓ hook-chain-runner decision short-circuit (B1) > a killed child whose capture merely contains the marker is not a decision 1077ms
   ✓ hook-chain-runner invalid :N suffix warning (C8) > warns on :0 and still runs the script with the default budget 377ms
   ✓ hook-chain-runner invalid :N suffix warning (C8) > warns on a negative suffix (:-1) and still runs the script 454ms
 ✓ tests/hooks/chainTelemetrySpawn.test.js (7 tests) 2942ms
   ✓ chained .sh telemetry ownership (BUG-3) > the same .sh invoked directly (no runner) still writes exactly one --finish row 387ms
   ✓ chained .sh telemetry ownership (BUG-3) > UKIT_HOOK_TELEMETRY_BY_RUNNER="0" leaves a direct hook armed 333ms
   ✓ chained .sh telemetry ownership (BUG-3) > UKIT_HOOK_TELEMETRY_BY_RUNNER="" leaves a direct hook armed 447ms
   ✓ chained .sh telemetry ownership (BUG-3) > chain verdict, stdout and exit code are byte-identical to the pre-fix contract for a denying .sh step 308ms
   ✓ chained .sh telemetry ownership (BUG-3) > marker is exported in chain-marker mode too (no --emit-verdict) 815ms
   ✓ chained .sh telemetry ownership (BUG-3) > unwritable hook-latency dir leaves chain verdict and exit code unchanged 488ms
 ✓ tests/hooks/chainTelemetryRowShape.test.js (3 tests) 2329ms
   ✓ consolidated chain telemetry row shape (O4) > keeps the five original scripts[] keys present and adds the failClosed boolean 1145ms
   ✓ consolidated chain telemetry row shape (O4) > records the failure taxonomy on a row whose gate was killed 1035ms
 ✓ tests/hooks/hookChainModuleSteps.test.js (6 tests) 2260ms
   ✓ hook-chain-runner .mjs module steps > kills a module step that outlives its :1 budget (failureKind timeout, killed) 1038ms
   ✓ hook-chain-runner .mjs module steps > mid-chain break before a fail-closed .mjs denies: exit 2 + stderr names the .mjs 1061ms
 ✓ tests/hooks/hookChainRunnerExit.test.js (3 tests) 2177ms
   ✓ hook-chain-runner exits after verdict (F-RC-2) > emits the JSON verdict then exits promptly even when a step pins the loop 1038ms
   ✓ hook-chain-runner exits after verdict (F-RC-2) > exits promptly on the --emit-verdict path with a pinned loop 1046ms

 Test Files  11 passed (11)
      Tests  218 passed (218)
   Start at  23:15:14
   Duration  13.87s (transform 397ms, setup 0ms, collect 732ms, tests 31.30s, environment 1ms, prepare 261ms)

Done in 14.19s.
```
`node --test tests/handoff/cycle42/perfFindings.test.js` (tests/handoff/** is excluded from the vitest glob, so the vitest filter matches no file; the suite is node:test): 5 pass, 0 fail.
Twin step (`cp template -> .claude/ukit/runtime` + `cmp`): exit 0 for hook-chain-runner.mjs and hook-telemetry.sh.
Real PreToolUse `Edit|Write` chain probe (6 scripts from settings.json, `node` shim on PATH, UKIT_HOOK_TELEMETRY_TIMEOUT_MS=1000):
- pre-fix (base runner + hook-telemetry.sh): 11 node spawns total, `--finish` = 6; rows by hook: 6 `.sh` rows + `hook-chain-runner`.
- post-fix: 5 node spawns total, `--finish` = 0; rows by hook: the same 6 `.sh` rows (now written by the runner) + `hook-chain-runner`.
Status: PASS
Note: none blocking. (1) Under the shim, the direct-hook `--finish` child sometimes missed its default 250ms watchdog and dropped the row, so the test fixture sets UKIT_HOOK_TELEMETRY_TIMEOUT_MS=1000 (existing cap); the product default is untouched. (2) Conditional existing tests (chainTelemetryRowShape / hookStageTiming / hookChainModuleSteps) needed no changes. (3) `src/decision/client.js:548-551` comment not touched (out of scope; code followed). (4) The ompHookBridge live/template parity and hookChainConsolidation settings parity tests need ignored twins absent in a fresh worktree; they pass once the twins are staged.

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: claude-opus-5-5
EXECUTOR_MODEL: claude-sonnet-5-5
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN: PASS
  command: task §Verification Commands (vitest 12-file list + `node --test tests/handoff/cycle42/perfFindings.test.js` + twin cp/cmp)
  result: vitest 11 files / 218 pass / 0 fail; perfFindings 5 pass / 0 fail; twins cmp exit 0
TEST_PLAN_COVERAGE: all-followed (cases 1-6; case 3 split into "0" and ""). RED re-proven independently: new test run against 21164f7e runtime in a detached worktree -> cases 1 and 5 fail (finish 1 vs 0; `by=` vs `by=1`), rest pass.
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Real PreToolUse Edit|Write chain probe (6 .sh steps, node shim) re-run by reviewer: pre-fix 11 node spawns / 6 `--finish`, post-fix 5 / 0. Per-hook row counts and row keys are identical (1 row per step + 1 runner row, same buildTimingRow shape). Claude Code (--emit-verdict) and omp (bridge -> runner, chain-marker mode) both get runner-owned rows. Codex/direct runs never see the marker and stay armed; their code path is unchanged apart from the early-return guard. UKIT_HOOK_TELEMETRY_TIMEOUT_MS=1000 in the test hides no regression: the RED discriminator is the shim argv log, written before `exec`, so it does not depend on the watchdog. The setting only loosens the unchanged direct `--finish` path. The 250ms default can drop rows on a loaded host, but that weakness existed before this change and was not introduced here. Gate-first hooks (reinject-context/session-episode/auto-prune-bash) are chained in settings.json, so their own ARMED branches now go quiet inside chains. The runner row covers them and uses the payload session_id. Not a regression.
