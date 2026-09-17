# TASK-017 — Make context scanning tail-bounded and async

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H04

## Goal
Stop reading/splitting up to 24 MiB synchronously per prompt. Scan a bounded transcript tail asynchronously while preserving compact-boundary and model-swap semantics.

## Target Files
- `.claude/hooks/context-window-guard.sh`, template mirror — use async tail scanner.
- `.claude/ukit/runtime/transcript-tail.mjs`, template mirror — bounded reverse-safe JSONL reader.
- `tests/hooks/contextWindowGuard.test.js` — large/transient-file regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | 24 MiB live transcript | read bytes stay under configured tail cap; no whole-file split |
| edge | first tail line is partial JSON | skip partial record, parse remaining records |
| edge | file grows/truncates during read | fail open without stack trace |
| happy | compact boundary/model swap | existing messages unchanged |

## Test Files
- `tests/hooks/contextWindowGuard.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/contextWindowGuard.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No sync transcript `stat/read/split` on UserPromptSubmit.
- [ ] Bytes read have a tested hard ceiling smaller than 24 MiB.
- [ ] Advisory-only exit behavior remains 0.

## Dependencies
- TASK-014

## Interfaces
- Consumes: `scanTranscriptTail(path,{maxBytes,signal})`.
- Produces: `{entries,truncated,bytesRead}` for context estimation.

## Discussion
If the tail omits the latest compact boundary, report estimate confidence as partial; do not pretend whole-session precision.

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
RED_OUTPUT: |
  yarn vitest run tests/hooks/contextWindowGuard.test.js (before implementation):
    ❯ tests/hooks/contextWindowGuard.test.js (40 tests | 1 failed | 10 skipped) 1734ms
      × context-window-guard.sh > 24 MiB transcript: stays advisory, reads only a bounded tail, and flags the estimate as partial 156ms
        → expected 'UKIT CONTEXT ALERT — live context ~1,…' to match /partial/i
    ⎯⯏ Failed Suites 1 ⎯⯏
    FAIL tests/hooks/contextWindowGuard.test.js > transcript-tail.mjs — bounded reverse-safe JSONL tail reader (H04)
    Error: Failed to load url .../templates/.claude/ukit/runtime/transcript-tail.mjs (resolved id: ...). Does the file exist?
    Tests  1 failed | 29 passed | 10 skipped (40)
  (Module missing → scanner suite fails to load; old hook reads the whole file and has no
  partial-confidence note → regression test fails. All 29 pre-existing cases still passed.)
Verification Output: |
  yarn vitest run tests/hooks/contextWindowGuard.test.js
    ✓ tests/hooks/contextWindowGuard.test.js (40 tests) 1765ms
    Test Files  1 passed (1)
        Tests  40 passed (40)

  yarn vitest run tests/consistency/templateParity.test.js
    ✓ tests/consistency/templateParity.test.js (2 tests) 11ms
    Test Files  2 passed (2)   [combined run: 42 passed (42)]

  bash -n templates/.claude/hooks/context-window-guard.sh
    BASH SYNTAX OK

  Extra fail-open probe (pre-install tree, no runtime helpers, 24 MiB transcript):
    exit=0, stdout empty, stderr empty
Status: PASS
Note: Live mirrors (.claude/hooks/context-window-guard.sh, .claude/ukit/runtime/transcript-tail.mjs)
seeded byte-identical from templates (gitignored, parity-tested). Hook now runs its heredoc as
ESM (`node --input-type=module`) for top-level await; all injected message texts unchanged;
partial-confidence note only fires when the tail window omits the latest compact boundary.
