# TASK-014 — Bound hook stdin before shell materialization

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H01

## Goal
Replace `INPUT=$(cat)` hot wrappers with a shared bounded stdin transport that starts deadline accounting before payload copying. Preserve full payload only where correctness requires it, via bounded temp-file streaming.

## Target Files
- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — migrate wrappers.
- `.claude/ukit/runtime/hook-input.mjs`, template mirror — new bounded reader API.
- `tests/hooks/hookInputBounds.test.js` — regression/contract tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | 32 MiB watchdog payload | Node deadline starts without shell env copy; payload policy is explicit |
| edge | malformed/truncated JSON | advisory hooks fail open; fail-closed security hooks reject safely without echo |
| edge | payload over configured cap | temp-file/stream path used or explicit classified refusal, never E2BIG |
| happy | normal payload parity | hook output/status unchanged |

## Test Files
- `tests/hooks/hookInputBounds.test.js`
- `tests/hooks/sensitiveDataGuard.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No latency-sensitive wrapper materializes unbounded stdin in a shell variable.
- [ ] Sensitive-data guard remains fail-closed/default-ON and never echoes a match.
- [ ] Live/template hooks remain byte-identical.

## Dependencies
- none

## Interfaces
- Consumes: hook JSON from stdin.
- Produces: `readHookInput({maxBytes, overflowPolicy}) -> Promise<{text,truncated,tempPath}>`.

## Discussion
Do not use a universal truncation policy: tool-result recording may use a temp file; security inspection must reject unknown overflow rather than silently skip scanning.
