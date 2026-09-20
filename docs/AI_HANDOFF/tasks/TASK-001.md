# TASK-001 — Runner `.mjs` module-step support

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-001, §FR-002, §FR-003, §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend `hook-chain-runner.mjs` so a chain arg ending in `.mjs` (with optional `:N` suffix)
executes IN-PROCESS via dynamic import + `runHook(ctx)`, with identical order/verdict/
timeout/telemetry semantics as `.sh` children.

## Target Files

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — add module-step branch
- `.claude/ukit/runtime/hook-chain-runner.mjs` — byte-identical mirror
- `tests/hooks/hookChainModuleSteps.test.js` — NEW test file

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `.mjs` step executes in-proc and returns verdict | `results[0].code===0`, stdout replayed verbatim in `--emit-verdict` | tmp fixture `.mjs` exporting `runHook` returning `{code:0,stdout:'ok-out'}` |
| 2 | edge | module step throws → failureKind `'error'`, code 1 (advisory) | chain continues past advisory throw | throwing fixture |
| 3 | edge | module step outlives `:1` budget → failureKind `'timeout'`, killed=true | AbortSignal honored; elapsed < 15s | `await new Promise(()=>{})` fixture |
| 4 | regression | mid-chain break before fail-closed `.mjs` → `skippedFailClosed` deny (exit 2 + stderr names the .mjs) | FAIL_CLOSED `.mjs` basename honored | killed .sh + `sensitive-data-guard.mjs` fixture name |
| 5 | unit | `:N` suffix parsed on `.mjs` args; per-step telemetry row appended | telemetry file row `hook` = `<name>.mjs` | tmp projectRoot + session fixture |

## Test Files

- `tests/hooks/hookChainModuleSteps.test.js`

## Verification Commands

```bash
yarn test tests/hooks/hookChainModuleSteps.test.js
yarn test tests/hooks/hookChainConsolidation.test.js tests/hooks/chainTimeoutSuffixes.test.js
```

## Acceptance Criteria

- [ ] All Test Cases PASS (RED first — runner currently ignores/rejects `.mjs` args).
- [ ] No regression in hookChainConsolidation/chainTimeoutSuffixes suites.
- [ ] `UKIT_HOOK_DEADLINE_MS` scrubbed from env before module import (SPEC §FR-001).
- [ ] `FAIL_CLOSED_SCRIPTS` extended with `sensitive-data-guard.mjs` +
  `block-dangerous.mjs` in this task (required for test #4; sole runner writer —
  TASK-005 verifies, never edits the runner).
- [ ] `.claude/` mirror byte-identical to template.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `runHookProcess` (hook-process.mjs), `appendTelemetryRow`, `recordHookTiming`
  (hook-telemetry.mjs), `resolveChain*` (hook-chain-budget.mjs) — all existing.
- Produces (pinned contract for TASK-002/003/004):
  - chain arg `*.mjs[:N]` → `await mod.runHook({payload, payloadText, projectRoot, env,
    deadlineMs, signal}) → {code, stdout, stderr}`
  - `export const hookFailClosed` optional; runner static `FAIL_CLOSED_SCRIPTS` extended
    with `sensitive-data-guard.mjs`, `block-dangerous.mjs` — REQUIRED in this task
    (TASK-001 is the sole writer of `hook-chain-runner.mjs`; TASK-005 only swaps args
    in settings/bridge and asserts the set entries exist).

## Executor Report

- EXECUTOR_TOOL: claude-code (Agent tool, worktree isolation)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (sole owner lane — direct execution)
- RED_OUTPUT: `yarn test tests/hooks/hookChainModuleSteps.test.js` → 6 failed / 6 (runner treated `.mjs` args as child processes: code 1, failureKind 'error'; no telemetry row; sensitive-data-guard.mjs not fail-closed so mid-chain break exited 0). Tail:
  ```
  FAIL tests/hooks/hookChainModuleSteps.test.js > parses :N on .mjs args and appends a per-step telemetry row
  AssertionError: expected 1 to be +0
  Test Files  1 failed (1) | Tests  6 failed (6)
  ```
- Verification Output:
  ```
  $ vitest run tests/hooks/hookChainModuleSteps.test.js
   ✓ tests/hooks/hookChainModuleSteps.test.js (6 tests) 2250ms
  Test Files  1 passed (1) | Tests  6 passed (6)

  $ vitest run tests/hooks/hookChainConsolidation.test.js tests/hooks/chainTimeoutSuffixes.test.js
   ✓ tests/hooks/chainTimeoutSuffixes.test.js (5 tests)
   ✓ tests/hooks/hookChainConsolidation.test.js (11 tests)
  Test Files  2 passed (2) | Tests  16 passed (16)
  ```
  `cmp` templates ↔ `.claude/` mirror → identical (MIRROR-IDENTICAL).
- Status: PASS
- Note: `.mjs[:N]` steps run in-proc via `import()` + `runHook(ctx)` (ctx = {payload, payloadText, projectRoot, env, deadlineMs, signal}); throw → 'error', race/AbortSignal deadline → 'timeout' + killed; infra-failure code 2 iff fail-closed else 1; `UKIT_HOOK_DEADLINE_MS` scrubbed from process.env + ctx.env around import; FAIL_CLOSED_SCRIPTS += `sensitive-data-guard.mjs`, `block-dangerous.mjs`; per-step `recordHookTiming` row emitted (hook = `<name>.mjs`).

## Reviewer Verdicts
- opus-r1: APPROVED-WITH-MINOR — findings: (1) AbortSignal advisory-only vs .sh SIGKILL (inherent; doc); (2) UKIT_HOOK_DEADLINE_MS restore can fire mid-next-import when aborted — skip restore on aborted; (3) code-fallback gives killed fail-closed .sh code:2 → --emit-verdict loses '<failureKind>' stderr diagnostic; (4) missing runHook → TypeError lacks script name; (5) non-conforming return → code:1 + fail-closed denies correctly; (6) telemetry parity verified; (7) block-dangerous in FAIL_CLOSED before manifest item (shipped wave 2).
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
