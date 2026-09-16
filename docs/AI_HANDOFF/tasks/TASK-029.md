# TASK-029 — Negotiate context capacity instead of hard-coding 500k

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H22

## Goal
Calculate warning/compact thresholds from verified runtime/model capacity, with conservative fallback when capacity is unknown.

## Target Files
- `.claude/hooks/context-window-guard.sh`, template mirror — capacity resolver.
- `.claude/ukit/runtime/context-capacity.mjs`, template mirror — precedence/validation.
- `tests/hooks/contextWindowGuard.test.js` — model/capacity matrix.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | model capacity below 500k | warning occurs before actual cap |
| matrix | explicit env/config/model metadata | documented precedence and clamped values |
| edge | unknown/malformed capacity | conservative default and `capacitySource=default` |
| gateway | model changes mid-session | latest verified capacity used; prior estimate isolated |

## Test Files
- `tests/hooks/contextWindowGuard.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/contextWindowGuard.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No unconditional 500k assumption.
- [ ] Capacity source is visible in safe diagnostics.
- [ ] Threshold ratios and lower/upper clamps are tested.

## Dependencies
- TASK-017

## Interfaces
- Consumes: `resolveContextCapacity({env,config,modelMetadata})`.
- Produces: `{tokens,source,confidence}`.

## Discussion
Do not infer capacity from provider name alone; unverified routes use the conservative fallback.
