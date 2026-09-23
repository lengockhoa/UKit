# TASK-007 — M04.1 wiring: ledger journal event, route-task emit, reinject-context resume

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M04.1 owner choice)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-013, FR-014, FR-015; §6 Integration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire the C10 record into the live path: `route-task.mjs` emits/updates it at route finalize (stage≠off), `execution-ledger.mjs` accepts a `resumable-run` journal event, and `reinject-context.mjs` consumes the same logical record on compaction resume — one format, no duplicate store.

## Target Files

- `template_project/.claude/ukit/index/route-task.mjs` — emit/update resumable record at finalize behind `continuity.resumableRun.stage`; sync installed copy `.claude/ukit/index/route-task.mjs`.
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` — add `resumable-run` to `LEDGER_EVENT_TYPES` + journal handling; sync installed copy `.claude/ukit/runtime/execution-ledger.mjs`.
- `template_project/.claude/ukit/runtime/reinject-context.mjs` — on compaction resume, read the record and reinject phase/nextAction/hypotheses (bounded); sync installed copy `.claude/ukit/runtime/reinject-context.mjs`.

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | route finalize at stage≠off writes record | `.ukit/storage/runs/<taskId>.json` exists, valid C10 | route fixture |
| 2 | unit (happy) | reinject-context after compaction reads record | reinjected block carries phase + nextAction, no master reread | persisted record |
| 3 | edge (off) | `continuity.resumableRun.stage='off'` | no record write, byte-identical route output | off config |
| 4 | edge (boundary) | new explicit task boundary | sticky workflow state reset, fresh record | new-task fixture |
| 5 | edge (stale) | source change between persist and resume | `stale` → dependent context invalidated, not full restart | changed fingerprint |
| 6 | edge (journal) | ledger `resumable-run` event under lock timeout | journaled + reconciled, never lost | contended lock |

## Test Files

- `tests/hooks/resumableRunWiring.test.js` (new)
- `tests/hooks/reinjectContextHook.test.js` — extend (resume consumption)

## Verification Commands

```bash
yarn test tests/hooks/resumableRunWiring.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/executionLedgerRiskGate.test.js tests/index/routeTaskAtomicWrites.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] One logical record across route/ledger/reinject; no second format.
- [ ] Stage `off` → zero change; resume restores correct phase.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-006 (consumes `resumable-run.mjs` API)

## Interfaces

- Consumes: `writeResumableRun`, `readResumableRun`, `invalidateResumableRun`, `RESUMABLE_RUN_SCHEMA_VERSION` (TASK-006); `recordLedgerEvent`/`appendJournalRecord` (existing ledger).
- Produces: ledger `resumable-run` event type; route-task finalize emit; reinject-context resume consumption of the C10 record.

---

## Discussion

(chưa có comment)

---
