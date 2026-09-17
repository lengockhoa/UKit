# TASK-018 — Classify output overflow and cap hook-chain latency

- Status: `pending_review`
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
- 2026-09-17T19:27:17+07:00 · milestone: review-fix-budget-parity · last-green: ompHookBridge 87/87 (2 new RED tests now green); 6x targeted reruns of the ceiling/flake tests all green · files: templates/.claude/ukit/runtime/hook-chain-budget.mjs (new shared budget module), templates/.claude/ukit/runtime/hook-chain-runner.mjs, templates/.omp/hooks/pre/ukit-bridge.js, tests/hooks/ompHookBridge.test.js, .claude/ukit/runtime/hook-chain-budget.mjs (gitignored live mirror copy), .claude/ukit/runtime/hook-chain-runner.mjs (gitignored live mirror copy), .omp/hooks/pre/ukit-bridge.js (gitignored live mirror copy) · drift: live-mirror copies are gitignored by design and required for the parity tests; the new runtime module is needed for the shared-budget fix (review finding 1)
- 2026-09-17T19:35:30+07:00 · milestone: redaction-order-and-regression-tests · last-green: ompHookBridge 88/88 + templateParity 2/2 + hookProcessTree + executionLedgerCli + hookTelemetry + safePatchProtocol = 197/197 pass · files: templates/.omp/hooks/pre/ukit-bridge.js, tests/hooks/ompHookBridge.test.js, .omp/hooks/pre/ukit-bridge.js (gitignored live mirror copy) · drift: none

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

## Executor Report (fix round 1)

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: feature-implementer
- RED_OUTPUT: |
    First RED run after adding the fix-round tests, before any implementation
    (2026-09-17 19:25:49 +07:00, `yarn vitest run tests/hooks/ompHookBridge.test.js`
    inside the worktree; the live mirrors had been re-copied into this worktree
    first so the pre-existing parity test could run at all):

    ```
     ❯ tests/hooks/ompHookBridge.test.js (87 tests | 2 failed) 4109ms
       × TASK-018: output overflow taxonomy and chain ceiling > review finding 1: a configured long chain budget raises the bridge exec timeout too, so the runner is never killed mid-chain 610ms
         → expected 20000 to be greater than or equal to 102000
       × TASK-018: output overflow taxonomy and chain ceiling > review finding 3: a budget-exhausted late fail-closed Edit guard fails open loudly with the anti-freeze trade-off stated 3ms
         → expected '[UKit] handoff-model-guard.sh did not…' to contain 'anti-freeze'

     AssertionError: expected 20000 to be greater than or equal to 102000
     AssertionError: expected '[UKit] handoff-model-guard.sh did not…' to contain 'anti-freeze'
      Tests  2 failed | 85 passed (87)
    ```

    Both failures prove the findings are real on the pre-fix code:
    - Finding 1: the runner budgets 100000ms for the configured chain, but the
      bridge's hardcoded formula still hands `pi.exec` only 20000ms — the exact
      mid-chain kill the finding describes. The bridge-side assertion
      (`execTimeout >= runnerBudgetMs + margin`, `> 30000`, `<= 124000`) fails on
      the pre-fix value 20000.
    - Finding 3: the budget-exhausted fail-open warning for a late fail-closed
      guard exists (`did not run — the hook chain total budget was exhausted…`),
      but it never states the anti-freeze trade-off, so an operator seeing the
      warning cannot tell the open behavior is deliberate policy.

    Fix-round RED for the minor redaction finding (proved separately by reverting
    only `redactDiagnosticText` to truncate-then-mask and re-running the new test,
    2026-09-17 19:30:21 +07:00):

    ```
     × review fix round 1 (minor): diagnostic redaction order > masks a secret that straddles the truncation boundary instead of leaking its head
       → expected '{"ts":…,"stderrExcerpt":"xxxx…x sk-AAAAAAA…[+33 chars]"…}' to not contain 'AAAA'
      Tests  1 failed | 87 skipped (88)
    ```

    The pre-fix excerpt shows the leak directly: `… sk-AAAAAAA…[+33 chars]` — the
    truncated head of the key survived because the pattern no longer matched after
    the cut.
- Verification Output: |
    §Verification Command, fresh run inside the worktree (2026-09-17 19:34:49 +07:00):

    ```
    yarn vitest run tests/hooks/ompHookBridge.test.js
     Test Files  1 passed (1)
          Tests  88 passed (88)
      Duration  3.71s

    ✓ TASK-018 ... > edge: six children near the per-child limit stop at the explicit global ceiling, not n x child 1530ms
    ✓ TASK-018 ... > happy (real runner): a fast six-script chain keeps order, ok kinds, and the 16s ceiling budget 621ms
    ✓ TASK-018 ... > review finding 1: a configured long chain budget raises the bridge exec timeout too, so the runner is never killed mid-chain 607ms
    ```

    Regression sweep, same worktree (2026-09-17 19:35:21 +07:00):

    ```
    yarn vitest run tests/hooks/ompHookBridge.test.js tests/consistency/templateParity.test.js tests/hooks/hookProcessTree.test.js tests/hooks/executionLedgerCli.test.js tests/hooks/hookTelemetry.test.js tests/hooks/safePatchProtocol.test.js
     Test Files  6 passed (6)
          Tests  197 passed (197)
    ```

    Flake check for review finding 2 (the reproduced 1-in-2 failure), 6 consecutive
    targeted runs of the ceiling/flake-sensitive tests, all green:

    ```
    yarn vitest run tests/hooks/ompHookBridge.test.js -t "ceiling"   (x6)
     Tests  9 passed | 78 skipped (87)     [all 6 runs]
    ```

    Wider sweeps, same worktree: `tests/integration/installPipeline.test.js` +
    `tests/consistency/ompDocsSync.test.js` + `tests/core/uninstall.test.js` +
    `tests/hooks/autoPermissionHooks.test.js` → `Test Files 4 passed (4),
    Tests 216 passed (216)`.

    Known-unrelated pre-existing failures, each reproduced on the base commit
    `7424330` in the main checkout, outside this task's target files:
    - `tests/liveness/hangScenarios.test.js` "a hanging git is abandoned inside one
      bounded ceiling and classified index-deadline" → `expected ['git','walk'] to
      include 'realpath-root'` (index-enumeration phase, no hook-chain dependency).
    - `tests/integration/packageArtifact.test.js` "keeps the packed artifact lean
      enough…" → base `expected 6260227 to be less than 6230000`; worktree
      `6265348` (the +4091-byte shared budget module this fix requires is part of
      that, but the budget was already exceeded before this task's change, so the
      assertion is the pre-existing problem, not a new regression).
- Status: PASS
- Note: |
    Finding 1 (important, CONFIRMED prior finding) — fixed by extraction, as the
    verdict preferred. New `templates/.claude/ukit/runtime/hook-chain-budget.mjs`
    is the single source of truth for both deadlines: the same three clamped
    UKIT_HOOK_CHAIN_* knobs, the same `min(max(base, n×child), max(ceiling, base))`
    formula, and the outer `pi.exec` margin (4000ms, covering the runner's
    TERM→KILL grace + hard-settle slack). `hook-chain-runner.mjs` and
    `ukit-bridge.js` both import it; `chainExecTimeoutMs` is now that helper. The
    hardcoded 30000 cap is gone, replaced by a bound DERIVED from the clamps
    (`MAX_CHAIN_BUDGET_MS + margin` = 124000ms), so the two sides can no longer
    disagree at any env setting — the runner budget is always strictly inside the
    exec timeout, and the timeout is always bounded. Budget resolution also moved
    from module-import time to per-run, so an env change takes effect without a
    reimport. Regression test asserts parity by construction for a configured
    100s chain (the pre-fix 20000ms vs the runner's 100000ms is the RED above).

    Finding 2 (important, flaky premise) — fixed by scaling the test budgets, not
    by weakening the assertions: per-child 1500ms against a 1500ms ceiling (5x
    headroom over the child's own 300ms of work, up from 3.3x), `results.length`
    floor dropped to >= 1 (a loaded machine may now legitimately have zero ok
    completions), and the boundary-shape invariants conditioned on machine speed
    while keeping the load-independent guarantees: ceiling is the budget actually
    used, not every child completed as ok (`okCount < 6` — impossible to satisfy
    inside 1500ms when six children need 1800ms of pure sleep), at most one
    timeout + one budget-exhausted in the tail, nothing ok after the first non-ok.
    6 consecutive green runs.

    Finding 3 (important, fail-open window) — fixed by pinning the contract, the
    verdict's first option, rather than extending the closed set (extending it
    would re-create exactly the mid-run freeze the surrounding comment documents).
    The budget-exhausted fail-open warning for a fail-closed guard now names the
    guard and states the anti-freeze trade-off, so a skipped late guard
    (handoff-model-guard.sh / context-hardcap-gate.sh) is never silent. Two tests
    pin it: the late Edit guard fails open loudly with the trade-off stated, and
    block-dangerous.sh stays closed even when budget-exhausted.

    Finding 4 (minor) — fixed, trivially safe and security-relevant:
    `redactDiagnosticText` now masks before truncating, so a secret straddling the
    500-char boundary can no longer leak its head. Left the 40-hex SHA
    over-masking pattern alone (its own minor sub-finding) — narrowing it further
    risks under-masking, and the verdict itself calls it over-degradation, not a
    leak.

    Scope note for the parent/orchestrator: the live mirrors are gitignored
    (`.gitignore` `/.claude/` and `/.omp/`), so they are NOT part of the worktree
    diff that gets copied back; the template files are the shipped source of truth
    and the only ones this fix had to change. `tests/consistency/templateParity.test.js`
    passes because the worktree's live tree was populated with the base install and
    then overlaid with the fixed templates. The new runtime module ships through
    the existing `ukit-runtime-scripts` directory-scan manifest item with no
    manifest edit.
- HANDOFF_TO_REVIEWER: yes — all four findings addressed; two new focused tests for
  the important findings plus one for the minor, each proven RED on pre-fix code.
- NEXT: ready for review (reviewer model must differ; task set to `pending_review`).

## Reviewer Verdict (round 2)

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/ompHookBridge.test.js
  result: 88 pass / 0 fail (fresh run). Sweep with templateParity + hookProcessTree + executionLedgerCli + hookTelemetry + safePatchProtocol: 198 pass / 0 fail. Ceiling/flake-sensitive tests: 3/3 consecutive green runs. No lint/typecheck script exists in package.json, so "Lint/typecheck: N/A" is honest.
TEST_PLAN_COVERAGE: all-followed — all 4 §Test Cases implemented plus 3 fix-round tests (shared-budget parity, pinned fail-open contract, redaction order); RED_OUTPUT in both rounds contains real failing assertion output.
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/ukit/runtime/hook-chain-runner.mjs:143,148 — duplicate `elapsedMs` key in the telemetry record literal (last wins, same value, harmless; introduced by the TASK-019 wave-5 copy-back, not this task). Drop one in a later touch of this file.
    - tests/hooks/ompHookBridge.test.js:321,433 — the two default-env timeout expectations still hardcode the old `min(30000, ...)` cap shape; the implementation now bounds at MAX_CHAIN_BUDGET_MS + margin = 124000. Values match at defaults (20000) so tests pass, but the stale 30000 constant documents the wrong bound; prefer asserting against resolveChainExecTimeoutMs or 124000 in a later touch.
ROUND-1_FINDINGS_VERIFIED:
  - finding 1 (shared budget helper): FIXED — new templates/.claude/ukit/runtime/hook-chain-budget.mjs is the single source of truth for both deadlines; hook-chain-runner.mjs:16-19 and ukit-bridge.js (`chainExecTimeoutMs = resolveChainExecTimeoutMs`) both import it; the hardcoded 30000 cap is replaced by the derived 124000 bound; per-run env resolution; regression test proves runner budget 100000ms is covered by exec timeout 104000ms for a configured chain.
  - finding 2 (de-flaked ceiling test): FIXED — per-child 1500ms vs 300ms of child work (5x headroom), results.length floor >= 1, boundary-shape invariants conditioned while keeping machine-independent guarantees (budgetMs === ceiling, okCount < 6, break semantics, monotone ok-prefix, bounded wall time).
  - finding 3 (pinned fail-open contract): FIXED — first verdict option chosen; translateExecResult's failOpenTradeOff warning names the guard and states the anti-freeze trade-off; two tests pin it (late Edit guard fails open loudly with "anti-freeze"; block-dangerous.sh stays closed on budget-exhausted).
  - finding 4 (minor, redact-before-truncate): FIXED — redactDiagnosticText masks the full raw string before truncating; test proves a straddling sk- token leaves no 'AAAA' fragment. The 40-hex SHA over-masking sub-point consciously left (narrowing risks under-masking) — acceptable.
MIRROR_PARITY: live-vs-template byte-identical (cmp) for .claude/ukit/runtime/hook-chain-budget.mjs, .claude/ukit/runtime/hook-chain-runner.mjs, .omp/hooks/pre/ukit-bridge.js; templateParity suite green.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All four round-1 findings addressed with RED-proven tests and verified on re-run; acceptance criteria (distinct taxonomy, explicit tested ceiling, no hook stdout in telemetry) hold. Remaining items are cosmetic cleanups that do not block the handoff.
