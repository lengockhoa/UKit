# TASK-002 — OMP-3/F-2: omp receipt dedupe + UKIT_HARNESS + extractExitCode

- Status: `pending_review`
- Size: `M`
- Owner: `Exec002`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S2
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

omp journals every tool result twice (PostToolUse chain `record-execution.mjs`
with default `harness:'claude-code'` + direct `recordExecutionReceipt({harness:'omp'})`),
so one failed test mints streak 2 and verification evidence never satisfies.
Set `UKIT_HARNESS=omp`, keep exactly one recording path, and harden
`extractExitCode` for omp `details` shapes.

## Target Files
- `templates/.omp/hooks/pre/ukit-bridge.js` — env for `pi.exec` children (~:55-56),
  direct receipt call (~:769-780)
- `templates/.claude/ukit/runtime/execution-ledger.mjs` — `extractExitCode`
  (:406-424) omp `details` shapes (reviewer correction: function lives here,
  not in the bridge)
## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | one tool result → exactly one ledger receipt with harness 'omp' | receipt count 1, harness correct | simulated PostToolUse event |
| 2 | edge | extractExitCode reads omp `details` shapes (nonzero exit) | returns the real exit code | omp-shaped details payload |
| 3 | regression | single failed test → verification streak 1 not 2; evidence satisfies | RED before fix, GREEN after | failing-test receipt |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — extend existing file

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
node --check templates/.omp/hooks/pre/ukit-bridge.js
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `recordExecutionReceipt({harness, exitCode, ...})` from execution-ledger.mjs (unchanged signature)
- Produces: `UKIT_HARNESS=omp` env var consumed by `record-execution.mjs` (:37 default)

---

## Discussion

- 2026-09-21 · Exec002 · **Recording-path choice**: kept the PostToolUse chain
  step `record-execution.mjs` and removed the direct
  `recordExecutionReceipt({harness:'omp'})` call in `runToolResult`. Rationale:
  (1) the chain step is the same recording path Claude Code uses, so
  `HOOK_EVENT_MAP` stays byte-parity with `templates/.claude/settings.json`
  (removing it from the omp map would break the case-1 parity test and create a
  second convention); (2) the chain step preserves MORE metadata — it receives
  the runner's `signal`/`deadlineMs` for the ledger lock budget, which the
  direct call never had; (3) the payload it sees is the same PostToolUse
  payload the bridge built (JSON round-trip is lossless for these fields).
  Trade-off accepted: if the runner transport fails outright, no receipt is
  journaled for that tool result — identical to Claude Code behavior.
- 2026-09-21 · Exec002 · **UKIT_HARNESS channel**: `pi.exec` forwards only
  `{cwd, signal, timeout}` to its spawn — an `env` option is dropped (verified
  against the bundled omp exec: `jv(e,t,s,o)` → `bk([e,...t], {cwd:s,
  signal:o?.signal, timeout:o?.timeout, ...})`). The only channel reaching the
  spawned runner AND its in-proc `.mjs` steps is the host environment, so the
  bridge stamps `process.env.UKIT_HARNESS = 'omp'` at module load.
- 2026-09-21 · Exec002 · **extractExitCode**: added `detailsExitCode()` probing
  `exitCode`/`exit_code` plus omp eval's `details.cells[].exitCode` (first
  non-zero wins, else last finite) across `tool_output.details`,
  `tool_result.details`, `details`, `tool_response.details`, `tool_output`,
  `tool_result`; `explicitError` now also honors `details.isError`. Fixed a
  latent bug: `Number(null) === 0` meant a JSON `"exitCode": null` journaled as
  a successful exit — candidates now skip null/undefined.

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: other (Oh My Pi)
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec002 (feature-implementer)
SUMMARY: omp tool_result now journals exactly one ledger receipt via the
record-execution.mjs chain step (direct call removed); UKIT_HARNESS=omp stamped
on the host env so the receipt is labeled 'omp'; extractExitCode reads omp
details shapes (exit_code, details.cells[].exitCode) and no longer coerces
JSON null to exit 0.
TEST_PLAN_FOLLOWED: task §Test Cases — all 3 implemented in
tests/hooks/ompHookBridge.test.js (real chain-runner e2e via symlinked
installed .claude tree)
FILES_CHANGED:
  - templates/.omp/hooks/pre/ukit-bridge.js: dropped recordExecutionReceipt
    import + direct call; added process.env.UKIT_HARNESS='omp' with rationale
    comment
  - templates/.claude/ukit/runtime/execution-ledger.mjs: detailsExitCode() +
    widened candidates; explicitError honors details.isError; null candidates
    skipped
  - tests/hooks/ompHookBridge.test.js: +127 lines, 3 TASK-002 tests
TESTS_ADDED:
  - tests/hooks/ompHookBridge.test.js: 'one tool_result → exactly one ledger
    receipt with harness omp', 'extractExitCode reads omp details shapes
    (snake_case and eval cells)', 'regression: a single failed verification
    mints streak 1, not 2 — no loop blocker'
RED_OUTPUT: |
  × one tool_result → exactly one ledger receipt with harness omp
    AssertionError: expected undefined to be 'omp' (UKIT_HARNESS unset)
  × extractExitCode reads omp details shapes
    AssertionError: expected […(4)] to have a length of 2 but got 4 (double record)
  × regression: streak 1 not 2
    AssertionError: expected 2 to be 1 (failedVerificationStreak.count)
VERIFICATION:
  command: yarn test tests/hooks/ompHookBridge.test.js
  result: 102 pass / 0 fail
  output_excerpt: |
    ✓ tests/hooks/ompHookBridge.test.js (102 tests) 3923ms
    Test Files 1 passed (1) · Tests 102 passed (102)
  command: node --check templates/.omp/hooks/pre/ukit-bridge.js
  result: exit 0 (SYNTAX OK); execution-ledger.mjs also checked — exit 0
  command: yarn test tests/hooks/
  result: 967 pass / 2 fail — both failures PRE-EXISTING on base commit
    0888770f (verified by stash+rerun): blockDangerous.test.js 'complete
    salvaged benign command' and blockDangerousModule.test.js 'allows: rm -rf
    node_modules' — the current template denies `rm -rf node_modules` while the
    tests still expect allow; unrelated to this change (no block-dangerous or
    test edits).
ISSUES: Worktree had no installed .claude/.omp copies or node_modules; created
  node_modules symlink and copied templates→.claude/.omp (all gitignored
  install artifacts) so live-mirror parity tests could run. 2 pre-existing
  block-dangerous test failures documented above.
HANDOFF_TO_REVIEWER: yes — STATUS DONE, all task tests green
NEXT: ready for review

---
