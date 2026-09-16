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
