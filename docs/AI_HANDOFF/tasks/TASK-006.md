# TASK-006 — Audit: core memory subsystem

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (b,c), FR-003; §6 row TASK-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the memory layer — `src/core/memory/{store,storeV2,storeV2Loader,records,
recordStore,retrieval,migrate,hygiene,learningCandidates,deltaOverlays,userMemory}.js`
(11 files) — for store/record corruption paths, migration data loss, overlay
conflict/rollback errors, retrieval ranking bugs, and unbounded growth; fix real
defects with regression tests.

## Target Files

- `src/core/memory/*.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `storeV2` write→read round-trip preserves record fields exactly | read(record).fields === written fields | temp store dir |
| 2 | edge (concurrency) | concurrent `recordStore` appends to the same store → no lost update, file stays valid | all N records present, JSONL/JSON parses | N parallel appends |
| 3 | edge (malformed input) | `migrate` on a store containing a corrupt record → skips/quarantines bad record, migrates the rest, reports the skip | good records migrated; corrupt one flagged, not silently dropped | store with 1 corrupt + 2 valid records |
| 4 | edge (boundary) | `deltaOverlays` rollback after a conflicting apply restores the exact prior state | post-rollback state deep-equals pre-apply | overlay with deliberate conflict |
| 5 | regression | one test per defect fixed during audit (store.js forget-flag class already fixed in HEAD — verify no sibling flags share the bug) | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/memory.test.js` — new file for cases 1–5.
- Existing coverage: `tests/core/{memoryRetrieval,memoryMigration,memoryV2,userMemory,learningCandidates,deltaOverlays,migrateLegacy}.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/memory.test.js tests/core/memoryRetrieval.test.js tests/core/memoryMigration.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/learningCandidates.test.js tests/core/deltaOverlays.test.js tests/core/migrateLegacy.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `storeV2`/`recordStore`/`userMemory` APIs consumed by `src/cli/commands/memory.js`, `src/core/userPlaybooks.js`, and learning-candidate flow — signatures must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
`store.js` forget always-true flag was fixed in HEAD commit — audit sibling flag
handling in `storeV2`/`records` for the same class. `learningCandidates` bounds were
also just fixed; check `deltaOverlays` validate/apply/conflict/rollback chain end-to-end
since it was C52 TASK-009 surface.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
