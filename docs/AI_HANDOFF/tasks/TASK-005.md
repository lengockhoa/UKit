# TASK-005 — F-15: verifier-classification mismatch

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

A user-approved broad suite (`vitest run` when the plan named `yarn test`)
records `scope='broad'`, but `evidenceSatisfied` demands
`targetedVerificationSucceeded` whenever routedCommands exist — Stop keeps
bouncing after a passing, explicitly-approved full suite. Honor
`explicitBroadRequested` in evidence evaluation.

## Target Files

- `templates/.claude/ukit/runtime/execution-ledger.mjs` — record path
  (:427-434,:560-565), evidenceSatisfied (:1443-1449)
- `templates/.claude/hooks/verification-guard.sh` — only if the flag originates
  there (:144-176); executor verifies

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | broad receipt + explicitBroadRequested → evidenceSatisfied true | satisfied | routedCommands present, broad pass recorded |
| 2 | edge | broad receipt WITHOUT explicitBroadRequested → still unsatisfied | not satisfied | same as above minus flag |
| 3 | regression | targeted receipt still satisfies as before | RED before fix (case 1), GREEN after; no regression on targeted | targeted pass recorded |

## Test Files

- `tests/hooks/executionLedger.test.js` — extend

## Verification Commands

```bash
yarn test tests/hooks/executionLedger.test.js
node --check templates/.claude/ukit/runtime/execution-ledger.mjs
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- TASK-003 (shares `templates/.claude/ukit/runtime/execution-ledger.mjs`)

## Interfaces

- Consumes: TASK-003's execution-ledger.mjs changes (same file, sequential)
- Produces: (none)

---

## Discussion

(chưa có comment)

---
