# TASK-004 — record-execution.mjs + ledger emitter (P3 fix)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-004, §8, §14 (P3 decision)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Resolves P3 (decision: in-proc module step — SPEC §14). Create
`record-execution.mjs` advisory dual-mode module (`runHook` + `isDirectRun()` CLI
replicating the `.sh` contract incl. `--record`) calling `recordExecutionReceipt`
in-proc, plus `setLedgerMessageEmitter` in `execution-ledger.mjs` so `noteSweepFailure`
systemMessages route into the step's returned stdout instead of fd 1. `.sh` becomes a
thin wrapper — unified strategy across all three hooks (SPEC §14).

## Target Files

- `templates/.claude/hooks/record-execution.mjs` — NEW advisory step (both modes)
- `templates/.claude/hooks/record-execution.sh` — rewrite to thin wrapper
  (staging + env + `node record-execution.mjs`)
- `templates/.claude/ukit/runtime/execution-ledger.mjs` — add `setLedgerMessageEmitter`
  + route `noteSweepFailure`'s `fsSync.writeSync(1,…)` through emitter when set
- `.claude/hooks/record-execution.mjs`, `.claude/hooks/record-execution.sh`,
  `.claude/ukit/runtime/execution-ledger.mjs` — mirrors
- `tests/hooks/recordExecutionModule.test.js` — NEW

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `runHook` records identical receipt as `record-execution.sh --record` | ledger receipt row equal (kind/file/success/exitCode) for same payload | tmp projectRoot, PostToolUse Edit + Bash + Read payloads |
| 2 | edge | malformed/empty payload → code 0, no output (silent advisory pass) | pass | `{}`, non-JSON text |
| 3 | edge | ledger import/call failure → stdout `{"systemMessage":"UKit record execution: runtime script failed — run: ukit install"}`, code 0 | exact message parity with `.sh` failure branch | import-mock failure fixture |
| 4 | regression | `setLedgerMessageEmitter` captures `noteSweepFailure` output into returned stdout (never fd 1); emitter reset in `finally` | message in `stdout`, runner verdict channel clean | forced sweep failure |
| 5 | unit | direct `record-execution.sh` thin wrapper → `.mjs` CLI still works | `tests/hooks/executionLedger*.test.js` green | spawn `.sh` wrapper |

## Test Files

- `tests/hooks/recordExecutionModule.test.js` (new)
- `tests/hooks/executionLedger.test.js`, `executionLedgerCli.test.js`,
  `executionLedgerConcurrency.test.js`, `executionLedgerDrainCommitRace.test.js`
  (existing — must stay green)

## Verification Commands

```bash
yarn test tests/hooks/recordExecutionModule.test.js tests/hooks/executionLedger.test.js \
  tests/hooks/executionLedgerCli.test.js tests/hooks/executionLedgerConcurrency.test.js \
  tests/hooks/executionLedgerDrainCommitRace.test.js
```

## Acceptance Criteria

- [ ] All Test Cases PASS (RED first).
- [ ] `.sh` thin wrapper preserves direct invocation + `--record` contract; identical
  failure messages (missing vs failed branches — in-proc collapses both into the
  "failed" message; document in code comment).
- [ ] `.claude/` mirrors byte-identical.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (runHook contract — pinned in SPEC §8, code may proceed in parallel)

## Interfaces

- Consumes: `recordExecutionReceipt({projectRoot, payload, toolName, harness, signal,
  deadlineMs})` from `ukit/runtime/execution-ledger.mjs` (existing export, line ~1223).

## Executor Report

- EXECUTOR_TOOL: claude-code (Agent tool task dispatch)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none — direct execution in worktree `.worktrees/task-004`,
  branch `handoff/task-004`, commit `0a167899`.
- RED_OUTPUT: `yarn test tests/hooks/recordExecutionModule.test.js` — 12 failed /
  2 passed (pre-implementation). Representative failures:
  `Error: Failed to load url .../templates/.claude/hooks/record-execution.mjs
  ... Does the file exist?` · `AssertionError: expected 'undefined' to be
  'function'` (setLedgerMessageEmitter) · `.sh` still emitting
  `"runtime script missing"` instead of the collapsed "failed" message ·
  `record-execution.mjs live mirror missing`.
- Verification Output:
  `yarn test tests/hooks/recordExecutionModule.test.js
  tests/hooks/executionLedger.test.js tests/hooks/executionLedgerCli.test.js
  tests/hooks/executionLedgerConcurrency.test.js
  tests/hooks/executionLedgerDrainCommitRace.test.js` →
  `Test Files 5 passed (5)` · `Tests 125 passed (125)` · Duration 9.91s.
  New file alone: 14/14 pass (receipt parity Edit/Bash/Read byte-equal minus ts;
  malformed → silent code 0; missing/throwing ledger → exact "failed"
  systemMessage; emitter captures noteSweepFailure + resets in finally; .sh thin
  wrapper + INPUT_FILE CLI record; mirror byte-identity).
- Status: PASS
- Note: `.claude/` mirrors are gitignored (installed via `node bin/ukit install`
  in-worktree); byte-identity is enforced by the mirror-parity test, not by
  tracked files. Ledger path overridable via `UKIT_EXECUTION_LEDGER_PATH`
  (mirrors `SCRIPT_PATH` precedent) for failure-fixture tests. In-proc collapse
  of "missing"→"failed" documented in `.mjs` + `.sh` comments per AC #2.
  `noteSweepFailure` now emits the full `{"systemMessage":…}\n` line through
  the emitter when set; fd-1 fallback unchanged for .sh/CLI callers.
- Produces:
  - `templates/.claude/hooks/record-execution.mjs` → `runHook(ctx)`,
    `hookFailClosed = false`, `isDirectRun()` CLI mode (`--record` compatible)
  - `execution-ledger.mjs` → `export function setLedgerMessageEmitter(fn|null)` —
    consumed only by `record-execution.mjs`.

## Reviewer Verdicts
- opus-r1: APPROVED-WITH-MINOR — P3 dedupe verified (exactly one record per tool call either path); emitter injection race-safe (sequential steps + finally null); findings: (7) latent: stale installed ledger lacking setLedgerMessageEmitter → writeSync(1) could corrupt --emit-verdict stdout (covered by manifest requires).
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
