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

- 2026-09-24T02:08:30+07:00 · milestone: resumable-run wiring green · last-green: resumableRunWiring 6/6 + reinjectContextHook 25/25 + verification set 46/46 + adjacent 110/110 · files: template_project/.claude/ukit/index/route-task.mjs, template_project/.claude/ukit/runtime/execution-ledger.mjs, template_project/.claude/ukit/runtime/reinject-context.mjs, template_project/.claude/ukit/runtime/resumable-run.mjs, tests/hooks/resumableRunWiring.test.js, tests/hooks/reinjectContextHook.test.js · drift: resumable-run.mjs gained resumableRunSourceFingerprint — the shared producer/consumer fingerprint helper the FR-014 resume contract needs (one format, no duplicated derivation)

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:W5T007
SUMMARY: Wired the C10 resumable-run record into the live path: route-task.mjs emits/updates it at route finalize behind continuity.resumableRun.stage (emitResumableRun + resolveResumableRunStage, pointer rides routeSummary.resumableRun through compaction), execution-ledger.mjs accepts a bounded `resumable-run` journal event (sanitize/parse/apply, newest-updatedAt wins), and reinject-context.mjs reinjects phase/nextAction/hypotheses from the same record on compaction resume (stage-off → zero reads). resumable-run.mjs gained resumableRunSourceFingerprint — the single shared producer/consumer fingerprint (index generatedAt + raw config hash).
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 covered (route emit happy, reinject resume happy, stage-off byte-identical, task-boundary reset, stale invalidation, journal-under-lock-timeout)
FILES_CHANGED:
  - template_project/.claude/ukit/index/route-task.mjs: emitResumableRun/resolveResumableRunStage/buildResumableRunRecord + finalize wiring + compactRouteSummary carry
  - template_project/.claude/ukit/runtime/execution-ledger.mjs: 'resumable-run' in LEDGER_EVENT_TYPES + sanitizeRunForJournal + parse/apply + recordLedgerEvent branch
  - template_project/.claude/ukit/runtime/reinject-context.mjs: buildResumableRunLines + dynamicLines wiring + anchor prefixes
  - template_project/.claude/ukit/runtime/resumable-run.mjs: resumableRunSourceFingerprint export
  - tests/hooks/resumableRunWiring.test.js: new (6 tests)
  - tests/hooks/reinjectContextHook.test.js: +2 tests (resume consumption, stage-off ignore)
TESTS_ADDED:
  - tests/hooks/resumableRunWiring.test.js: writes a valid C10 record at stage != off; stage off writes no record and keeps the route byte-identical; new explicit task boundary resets the record; source/index change marks stale and invalidates plans only; commits a resumable-run event onto the ledger; journals a resumable-run event under lock timeout and reconciles on next lock
  - tests/hooks/reinjectContextHook.test.js: reinjects the persisted resumable run phase and next action after compaction; ignores the resumable record when stage is off
RED_OUTPUT: |
  FAIL  tests/hooks/resumableRunWiring.test.js > route finalize emits the resumable run record > writes a valid C10 record under .ukit/storage/runs at stage != off
  AssertionError: expected undefined to be truthy   (routeSummary.resumableRun absent)
  FAIL  ... > a new explicit task boundary resets the record instead of merging stale state
  FAIL  ... > a source/index change between persist and resume marks the record stale and invalidates plans only
    (resumableRunSourceFingerprint not exported)
  FAIL  ... > commits a resumable-run event onto the ledger when the lock is free
  AssertionError: expected undefined to be true   (result.committed — 'resumable-run' rejected as invalid-event)
  FAIL  ... > journals a resumable-run event under lock timeout and reconciles it on the next lock
  AssertionError: expected undefined to be true   (journaled)
   Test Files  1 failed (1)   Tests  5 failed | 1 passed (6)
VERIFICATION:
  command: yarn test tests/hooks/resumableRunWiring.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/executionLedgerRiskGate.test.js tests/index/routeTaskAtomicWrites.test.js
  result: 4 files / 46 tests, all pass
  output_excerpt: |
     ✓ tests/hooks/resumableRunWiring.test.js (6 tests) 597ms
     ✓ tests/index/routeTaskAtomicWrites.test.js (5 tests) 2567ms
     ✓ tests/hooks/reinjectContextHook.test.js (25 tests) 2773ms
     ✓ tests/hooks/executionLedgerRiskGate.test.js (10 tests) 3ms
     Test Files  4 passed (4)
     Tests  46 passed (46)
  adjacent_regression: |
    yarn test tests/hooks/executionLedger.test.js tests/hooks/executionLedgerConcurrency.test.js
      tests/hooks/executionLedgerDrainCommitRace.test.js tests/core/resumableRun.test.js
      tests/index/routeTaskUserLayer.test.js tests/index/routeTaskRiskEscalation.test.js
      tests/index/routeTaskLimits.test.js tests/index/resolvedRouteContract.test.js
    → Test Files 8 passed (8), Tests 110 passed (110)
ISSUES: none — installed-copy sync is automatic via manifests/platform.full.yaml directory items (same as TASK-006)
HANDOFF_TO_REVIEWER: yes — STATUS DONE, per handoff protocol
NEXT: ready for review
```

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/hooks/resumableRunWiring.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/executionLedgerRiskGate.test.js tests/index/routeTaskAtomicWrites.test.js
  result: 46 pass / 0 fail (4 files, re-run on main @ HEAD)
TEST_PLAN_COVERAGE: all-followed — 6/6 cases (emit happy, resume happy, stage-off byte-identical, boundary reset, stale invalidation, journal-under-lock-timeout); RED_OUTPUT contains real assertion failures
FINDINGS:
  critical: none
  important: none
  minor:
    - file: template_project/.claude/ukit/runtime/reinject-context.mjs:80 — malformed non-'off' stage string still triggers a record read (check is `typeof stage !== 'string' || stage === 'off'`); route-side resolveResumableRunStage maps malformed → 'off'. Harmless (no record can exist without a valid stage write) but diverges from the shared absent/malformed → 'off' contract the comment claims.
    - file: template_project/.claude/ukit/index/route-task.mjs:2163 — ledger pointer event uses `record.updatedAt ?? Date.now()`; buildResumableRunRecord never sets updatedAt so the fallback always fires, while writeResumableRun stamps its own updatedAt internally. Ordering still correct (newest-wins), but the ledger ts can differ from the persisted record's stamp by a few ms.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: One logical C10 record across route/ledger/reinject confirmed — pointer rides routeSummary.resumableRun through compaction, ledger carries bounded sanitized pointer only, reinject consumes the same file. Stage-off paths verified byte-identical (conditional spreads, null before I/O). Installed-copy sync is via manifest directory item (`.claude/ukit/` is gitignored) — claim verified.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: single-model harness — devin/swe-2 is the only model available on this harness, so executor and reviewer models are identical by necessity.
APPROVED: 2026-09-23 for C52 (recorded in docs/AI_HANDOFF/PLAN.md)
SCOPE: this review only; the same-model refusal in the reviewer contract is waived per the human-approved override.
