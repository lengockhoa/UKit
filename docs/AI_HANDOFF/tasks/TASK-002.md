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

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted — human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override, cycle C43)
VERIFICATION_RERUN:
  command: yarn test tests/hooks/ompHookBridge.test.js
  result: 110 pass / 1 fail (after syncing stale install mirrors; the 1 fail is the TASK-018 regression below — all 3 TASK-002 tests PASS)
  command: node --check templates/.omp/hooks/pre/ukit-bridge.js && node --check templates/.claude/ukit/runtime/execution-ledger.mjs
  result: exit 0 both files
  command: yarn test tests/hooks/ (5 affected files re-run post mirror-sync)
  result: 216 pass / 1 fail — same TASK-018 test; 5 byte-identical-mirror failures were stale .claude/.omp install artifacts (environmental, resolved by re-sync)
TEST_PLAN_COVERAGE: all-followed — 3/3 tests implemented with real assertions; RED_OUTPUT contains genuine failing-test output (AssertionError + streak counts)
FINDINGS:
  critical:
    - none
  important:
    - file: templates/.claude/ukit/runtime/execution-ledger.mjs:418-420 — detailsExitCode() coerces Number(null)===0 BEFORE probing exit_code/cells[]: {exitCode:null, exit_code:3}→0 and {exitCode:null, cells:[{exitCode:5}]}→0 (verified by direct execution). The task's own stated fix — "a JSON exitCode:null must never journal as exit 0" — is applied to the outer candidate loop but not inside this helper, so a null camelCase key still masks the real non-zero code and the receipt journals success. Fix: skip null/undefined in the direct-probe loop exactly as extractExitCode's candidate loop does.
    - file: tests/hooks/ompHookBridge.test.js:2093-2103 — withChainEnv returns fn() without awaiting: its finally restores UKIT_HOOK_CHAIN_* synchronously, so runScriptChain — which now yields at await createPayloadReferenceAsync (TASK-008) — resolves chainExecTimeoutMs AFTER env restore → 56000 vs expected ≥102000. 'TASK-018 review finding 1' fails deterministically at HEAD; verified PASS at plan commit 0888770f in a detached worktree. Root cause is TASK-008's async staging, but the failing test lives in this task's file and blocks the shared verification command. Fix: await fn() inside try (or resolve the timeout before the first await in runScriptChain).
  minor:
    - file: templates/.omp/hooks/pre/ukit-bridge.js:782 — unmapped tools (mapToolName→null, e.g. Task/WebFetch) now journal NO receipt; the removed direct call journaled every tool_result unconditionally. Only affects 'other'-kind receipts / ledger-activity detection — acceptable if intentional, but worth a comment.
    - file: templates/.omp/hooks/pre/ukit-bridge.js:37 — process.env.UKIT_HARNESS='omp' unconditionally overwrites a pre-set value; a ??= guard would be safer for embedded/test hosts.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Core OMP-3 mechanism is correct — single recording path via record-execution.mjs chain step, UKIT_HARNESS reaches both spawned runner and in-proc .mjs steps (verified: runner inherits host env; module steps share process.env). The two important findings are small, well-scoped fixes; the second may belong to TASK-008's owner since its async staging exposed the helper bug.

---

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted — human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override, cycle C43)
VERIFICATION_RERUN:
  command: yarn test tests/hooks/ompHookBridge.test.js
  result: 112 pass / 0 fail (includes new null-coercion regression test + previously-failing 'TASK-018 review finding 1')
  command: node --check templates/.omp/hooks/pre/ukit-bridge.js && node --check templates/.claude/ukit/runtime/execution-ledger.mjs
  result: exit 0 both files
  command: yarn test tests/hooks/
  result: 1006 pass / 0 fail — 52 files, zero failures (the 2 pre-existing block-dangerous failures no longer reproduce at HEAD)
TEST_PLAN_COVERAGE: all-followed — original 3 tests still pass; fix round added a 4th regression test covering the null-coercion path with real assertions (receipts[0].exitCode===2, receipts[1].exitCode!=0)
FINDINGS:
  critical:
    - none
  important:
    - none — both round-1 important findings verified fixed: detailsExitCode() now skips null/undefined before Number() coercion (execution-ledger.mjs:419-421, verified {exitCode:null,exit_code:2}→2 and {exitCode:null}→null via new test); withChainEnv is async and awaits fn() so env restore happens after runScriptChain resolves chainExecTimeoutMs (ompHookBridge.test.js:2093-2106, sole caller at :2129 awaits it)
  minor:
    - file: templates/.omp/hooks/pre/ukit-bridge.js:782 — carried over: unmapped tools (mapToolName→null) journal no receipt; acceptable if intentional, still worth a comment
    - file: templates/.omp/hooks/pre/ukit-bridge.js:37 — carried over: process.env.UKIT_HARNESS='omp' unconditionally overwrites a pre-set value; a ??= guard would be safer for embedded/test hosts
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Fix commit da341a6f contains no separate Executor Report block on this file — the fix evidence is the diff itself plus the new regression test; verification re-run by reviewer is green end-to-end.
