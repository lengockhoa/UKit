# TASK-013 — Align checked-in gateway fail-fast posture

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H25

## Goal
Remove checkout drift that still disables non-streaming recovery for 10 minutes. Render/install must keep fallback enabled and idle detection at 120 seconds.

## Target Files
- `.claude/settings.json` — change only the two legacy values.
- `tests/core/gatewayResilienceEnv.test.js` — assert checked-in mirror no longer carries legacy posture.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | checked-in settings posture | RED: `1/600000`; GREEN: `0/120000` |
| happy | source defaults | exported defaults remain `0/120000` |
| edge | template remains tokenized | template contains no hardcoded managed values |
| edge | unrelated settings/env | byte-equivalent except the two managed values |

## Test Files
- `tests/core/gatewayResilienceEnv.test.js`

## Verification Commands
```bash
yarn vitest run tests/core/gatewayResilienceEnv.test.js
```
Lint/typecheck: N/A (no scripts).

## Acceptance Criteria
- [ ] `.claude/settings.json` has fallback `0`, idle `120000`.
- [ ] Template rendering remains owned by installer logic.
- [ ] No unrelated settings change.

## Dependencies
- none

## Interfaces
- Consumes: `GATEWAY_RESILIENCE_ENV_DEFAULTS` from `src/core/gatewayResilienceEnv.js`.
- Produces: checked-in dev settings matching installed 2.4.2 posture.

## Discussion
Regression is configuration drift, not a request to overwrite non-legacy user-tuned values during install.
