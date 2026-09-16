# TASK-031 — Remove OMP payload maintenance from critical path

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H24

## Goal
Keep `@temp-file` payload transport but eliminate synchronous stale-file sweeping and unbounded payload file work before the hook chain starts.

## Target Files
- `.omp/hooks/pre/ukit-bridge.js`, template mirror — bounded create/read and sampled cleanup.
- `.claude/ukit/runtime/hook-payload-store.mjs`, template mirror — atomic payload lifecycle.
- `tests/hooks/ompHookBridge.test.js` — slow-store/cleanup regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | thousands of stale temp files | request does not synchronously scan all entries |
| happy | normal inline payload | chain receives byte-equivalent JSON and cleanup is O(1) |
| edge | payload exceeds inline/arg limit | temp file transport succeeds within cap |
| edge | payload file missing/partial | classified transport failure with policy-correct response |
| security | fail-closed hook cannot read payload | block; no payload excerpt echoed |

## Test Files
- `tests/hooks/ompHookBridge.test.js`
- `tests/hooks/sensitiveDataGuard.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/ompHookBridge.test.js tests/hooks/sensitiveDataGuard.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Critical path performs O(1) payload-file operations.
- [ ] Cleanup is sampled/bounded and outside the active chain budget.
- [ ] Files are owner-only and removed after use where safe.

## Dependencies
- TASK-014, TASK-016, TASK-018

## Interfaces
- Consumes: `createPayloadReference(text,{maxBytes,deadlineMs})`.
- Produces: inline text or `@<safe-temp-path>` plus cleanup handle.

## Discussion
Do not remove temp transport: it protects macOS `ARG_MAX`; improve its lifecycle instead.
