# TASK-027 — Preserve ledger evidence on lock timeout

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H19

## Goal
Never mutate execution-ledger state unlocked after lock acquisition expires. Preserve evidence in a bounded append journal and reconcile it under the next acquired lock.

## Target Files
- `.claude/ukit/runtime/execution-ledger.mjs`, template mirror — journal/reconcile protocol.
- `tests/hooks/executionLedgerConcurrency.test.js` — contention/crash regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | lock timeout during evidence write | main state untouched; event journaled once |
| happy | uncontended write | event commits directly and journal remains empty |
| edge | 16 concurrent writers | reconcile without evidence/counter loss or duplication |
| edge | malformed journal record | quarantine/report record; valid records continue |
| crash | process exits before rename | prior main ledger remains parseable |

## Test Files
- `tests/hooks/executionLedgerConcurrency.test.js`
- `tests/hooks/executionLedgerCli.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/executionLedgerConcurrency.test.js tests/hooks/executionLedgerCli.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No ledger read-modify-write occurs without ownership of its lock.
- [ ] Journal records are route-scoped, idempotent, bounded, and atomic.
- [ ] Reconciliation occurs within the caller deadline.

## Dependencies
- TASK-028

## Interfaces
- Consumes: `recordLedgerEvent(event,{signal,deadlineMs})`.
- Produces: `{committed|journaled|rejected, eventId}`.

## Discussion
Never include prompt bodies or detected secrets in journal records; store hashes and safe metadata only.
