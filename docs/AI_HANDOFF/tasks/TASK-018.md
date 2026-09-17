# TASK-018 — Classify output overflow and cap hook-chain latency

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H06,H07

## Goal
Treat ENOBUFS as output overflow, not timeout, and prevent chain budgets from growing linearly to 24 seconds without a critical-path ceiling.

## Target Files
- `.claude/ukit/runtime/hook-chain-runner.mjs`, template mirror — failure taxonomy and capped total budget.
- `.omp/hooks/pre/ukit-bridge.js`, template mirror — consume taxonomy and redact diagnostics.
- `tests/hooks/ompHookBridge.test.js` — overflow/budget regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | child emits 3 MiB | `failureKind=output-overflow`, not `killed/timeout` |
| edge | six children near per-child limit | chain stops at configured global ceiling |
| edge | fail-closed security child overflows | block with redacted infrastructure message |
| happy | normal six-hook chain | order and decisions preserved |

## Test Files
- `tests/hooks/ompHookBridge.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/ompHookBridge.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Overflow, timeout, signal, and exit-code failures are distinct.
- [ ] Total PreToolUse chain ceiling is explicit and tested.
- [ ] No hook stdout content containing possible secrets enters telemetry.

## Dependencies
- TASK-016

## Interfaces
- Consumes: TASK-016 process result.
- Produces: runner result with `failureKind` and `budgetExhausted`.

## Discussion
Do not silently raise `MAX_BUFFER_BYTES`; classify and constrain output at the emitting hook where possible.

## Progress
- 2026-09-17T10:17:27+07:00 · milestone: red-tests · last-green: 65/73 tests in tests/hooks/ompHookBridge.test.js pass; 8 RED by design (5 TASK-018 contract tests, 2 ceiling-formula assertion updates, 1 parity test waiting on live-mirror copy) · files: tests/hooks/ompHookBridge.test.js · drift: none
- 2026-09-17T10:29:47+07:00 · milestone: green-taxonomy-ceiling · last-green: ompHookBridge 73/73 + hookProcessTree + executionLedgerCli = 154/154 pass · files: templates/.claude/ukit/runtime/hook-chain-runner.mjs, templates/.omp/hooks/pre/ukit-bridge.js, tests/hooks/ompHookBridge.test.js, .claude/ukit/runtime/hook-chain-runner.mjs (gitignored live mirror copy), .omp/hooks/pre/ukit-bridge.js (gitignored live mirror copy) · drift: live-mirror copies are gitignored by design and required for parity tests

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: feature-implementer
- RED_OUTPUT: |
    First RED run (2026-09-17 10:16:31 +07:00, `yarn vitest run tests/hooks/ompHookBridge.test.js` inside the worktree, before any implementation):

    ```
     Test Files  1 failed (1)
          Tests  8 failed | 65 passed (73)
       Duration  5.80s

     FAIL  tests/hooks/ompHookBridge.test.js > case 6: real omp v17.4.2 event and exec contracts > uses event.toolName, invokes a real command + args[] pi.exec shape, and supplies payload through stdin
     FAIL  tests/hooks/ompHookBridge.test.js > case 6: real omp v17.4.2 event and exec contracts > scales the exec timeout with the chain size so later scripts are not orphaned
     FAIL  tests/hooks/ompHookBridge.test.js > TASK-018: output overflow taxonomy and chain ceiling > regression: a child emitting 3 MiB is classified output-overflow, not killed/timeout, and its stdout is dropped
     FAIL  tests/hooks/ompHookBridge.test.js > TASK-018: output overflow taxonomy and chain ceiling > edge: six children at the per-child limit stop at the explicit global ceiling, not n x child
     FAIL  tests/hooks/ompHookBridge.test.js > TASK-018: output overflow taxonomy and chain ceiling > edge: a fail-closed security child that overflows blocks with a redacted infrastructure message
     FAIL  tests/hooks/ompHookBridge.test.js > TASK-018: output overflow taxonomy and chain ceiling > happy (real runner): a fast six-script chain keeps order, ok kinds, and the 16s ceiling budget
     FAIL  tests/hooks/ompHookBridge.test.js > TASK-018: output overflow taxonomy and chain ceiling > runner failure taxonomy keeps overflow, timeout, signal, and exit-code failures distinct
     FAIL  tests/hooks/ompHookBridge.test.js > live/template bridge parity > keeps the ignored live OMP bridge byte-identical to its template
    ```

    Representative RED assertions (expected reasons, all before implementation existed):
    - `AssertionError: expected undefined to be 'output-overflow'` — runner results carried no `failureKind` field.
    - `AssertionError: taxonomy must name "output-overflow"` — `'output-overflow'` absent from hook-chain-runner.mjs source.
    - `AssertionError: expected false to be true` (block) — overflowed fail-closed gate fell into the legacy killed path and failed OPEN.
    - `expected 24000 to be 16000` (budgetMs) — linear growth uncapped; `expected 26000 to be 20000` (bridge exec timeout, updated formula assertions).
    - parity ENOENT: gitignored live mirror not yet copied into the worktree (copied at GREEN).
- Verification Output: |
    §Verification Command, fresh run inside the worktree (2026-09-17 10:31:02 +07:00):

    ```
    yarn run v1.22.22
    $ node_modules/.bin/vitest run tests/hooks/ompHookBridge.test.js
     RUN  v2.1.9
     ✓ tests/hooks/ompHookBridge.test.js (73 tests) 2571ms
       ✓ TASK-018 ... > edge: six children near the per-child limit stop at the explicit global ceiling, not n x child 1539ms
       ✓ TASK-018 ... > happy (real runner): a fast six-script chain keeps order, ok kinds, and the 16s ceiling budget 645ms
     Test Files  1 passed (1)
          Tests  73 passed (73)
    Done in 3.15s.
    ```

    Targeted regression sweeps, same worktree:
    - `yarn vitest run tests/hooks/ompHookBridge.test.js tests/hooks/hookProcessTree.test.js tests/hooks/executionLedgerCli.test.js` → `Test Files 3 passed (3), Tests 154 passed (154)` (includes TASK-016's real chain-runner orphan reaper test through the modified runner).
    - `yarn vitest run tests/core/uninstall.test.js tests/integration/packageArtifact.test.js tests/integration/installPipeline.test.js tests/consistency/ompDocsSync.test.js` → `Test Files 4 passed (4), Tests 187 passed (187)` (all other suites referencing ukit-bridge.js).
- Status: PASS
- Note: |
    Implementation summary: hook-chain-runner.mjs gained (1) a chain-level failure taxonomy (`ok` / `exit-code` / `output-overflow` / `timeout` / `signal` / `error` / `budget-exhausted`) mapped from TASK-016's process-level kinds, (2) an explicit critical-path ceiling — `totalBudgetMs = min(max(base, n×child), max(ceiling, base))`, default ceiling 16000ms, so six hooks stop budgeting 24000ms, (3) `budgetExhausted` on the chain result and on skipped entries, (4) overflowed children's stdout is dropped at the runner (nothing that may embed secrets leaves the process), (5) clamped env knobs `UKIT_HOOK_CHAIN_BASE_MS` / `UKIT_HOOK_CHILD_BUDGET_MS` / `UKIT_HOOK_CHAIN_CEILING_MS` (test + ops affordance; MAX_BUFFER_BYTES untouched per Discussion). ukit-bridge.js consumes the taxonomy: overflow on a fail-closed script blocks with a fixed redacted infrastructure message, overflow on advisory scripts fails open, budget-exhausted/timeout/signal are distinct infrastructure outcomes that never forward hook output, `chainExecTimeoutMs` mirrors the ceiling (min(30000, 16000 + 4000) = 20s for six hooks, margin now covers TERM→KILL grace + hard settle slack), and hook-errors diagnostics record only a bounded, secret-masked `stderrExcerpt` plus lengths — never hook stdout content. Live mirrors copied inside the worktree (both files are gitignored).

    Ceiling-test semantics: the runner breaks the chain on the first killed child, so the six-slow-children scenario cannot have a machine-independent exact entry shape; the test therefore asserts the machine-independent invariants (configured ceiling in budgetMs, wall time bounded by ceiling + slack, all completions `ok`, at most one timeout + one budget-exhausted in the tail) with six children needing 1.8s of pure sleep against a 1500ms ceiling — no machine speed can complete the chain inside the ceiling. During development exactly one transient failure occurred (never reproduced across 12 subsequent green runs; spawnSync headroom raised to 15s as hardening). Milestones committed in-worktree only: 352e4e8 (red-tests), 34faf94 (green-taxonomy-ceiling).

## Reviewer Verdict

VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important:
    - templates/.omp/hooks/pre/ukit-bridge.js:311-320 — CONFIRMED prior finding: chainExecTimeoutMs hardcodes 10000/4000/16000 while the runner honors UKIT_HOOK_CHAIN_BASE_MS / UKIT_HOOK_CHILD_BUDGET_MS / UKIT_HOOK_CHAIN_CEILING_MS (templates/.claude/ukit/runtime/hook-chain-runner.mjs:33-35, clamped up to 60000/60000/120000), so a configured 60-120s chain is killed by the bridge exec timeout at 14-20s (min(30000, min(max(10000,n*4000),16000)+4000)). The killed runner becomes transportFailed and, for Edit|Write (failClosedOnTransportError, bridge:594), returns block:true (bridge:490) — every edit blocked until the env var is removed. The runner comment (hook-chain-runner.mjs:26) "Mirrored by ukit-bridge.js ... keep the two in sync" is only true for default env. Fix: extract a shared budget-resolution helper under templates/.claude/ukit/runtime/ imported by both files (the bridge already imports runtime modules), or read the same three env names with identical clamps and the same min(max(base,n*child),max(ceiling,base)) formula here, and reconcile the 30000 hard cap with the 120000 env max.
    - tests/hooks/ompHookBridge.test.js:1678 — flaky premise, reproduced 1-in-2 runs on this host (TASK-016's reviewer hit the same assertion): under load the FIRST child (sleep 0.3 vs clamped 500ms budget) is killed at its own deadline, the chain breaks, and results.length===1 fails toBeGreaterThanOrEqual(2). Fix: assert >= 1 and condition the boundary-shape invariants on an ok prefix existing, or scale the clamped budgets (e.g. child 1000ms / ceiling 3000ms with the elapsedMs bound raised) so a loaded machine cannot kill child 0.
    - templates/.omp/hooks/pre/ukit-bridge.js:125,255-264 + templates/.claude/ukit/runtime/hook-chain-runner.mjs:83-96 — the new 16s ceiling widens a fail-open window: a budget-exhausted skip of a late fail-closed guard (handoff-model-guard.sh / context-hardcap-gate.sh, positions 5-6 of the Edit|Write chain) fails open because only block-dangerous.sh stays closed (TIMEOUT_STAYS_CLOSED); pre-TASK-018 the 24s budget made that skip rare. Either pin the current fail-open-with-warning contract with a test and a comment stating the anti-freeze trade-off, or consciously extend the closed set for budget-exhausted.
  minor:
    - templates/.omp/hooks/pre/ukit-bridge.js:143-161 — redactDiagnosticText truncates to 500 chars before masking, so a secret straddling the cut leaks its head (pattern min-lengths no longer match, e.g. an sk- fragment under 16 chars); redact first, then truncate. Also the \b[0-9a-f]{40,}\b/gi pattern masks every 40-hex run including ordinary git SHAs, over-degrading diagnostics.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Taxonomy distinctness, ceiling formula, overflow stdout drop, fail-closed overflow blocking, and redacted telemetry all verified correct; live/template mirrors byte-identical; both importants are cheap targeted fixes.
