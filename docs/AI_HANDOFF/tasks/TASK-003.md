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

(none yet)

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

