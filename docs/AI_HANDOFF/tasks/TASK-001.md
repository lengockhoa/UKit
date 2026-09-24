# TASK-001 — Memory I/O inventory (readers/writers call graph)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the complete reader/writer inventory of the memory subsystem — source modules,
CLI, shipped mirrors and hook — as a fixed markdown table, plus a vitest doc-test that
fails if the table drifts from the required path list. Read-only audit; no source edits.

## Target Files

- `docs/AI_HANDOFF/inventory/memory-io-inventory.md` (new) — the inventory table.
- `tests/docs/memoryInventory.test.js` (new) — completeness/integrity validation.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `covers all required paths` | Table contains a row for each of the 15 required paths: 11 `src/core/memory/*.js` (deltaOverlays, hygiene, learningCandidates, migrate, recordStore, records, retrieval, store, storeV2, storeV2Loader, userMemory) + `src/cli/commands/memory.js` + `template_project/.claude/ukit/index/route-task.mjs` + `template_project/.claude/ukit/runtime/reinject-context.mjs` + `template_project/.claude/hooks/session-episode.sh` | inventory md on disk |
| 2 | edge (completeness) | `no orphan memory module` | Set of `src/core/memory/*.js` files found on disk === set of `src/core/memory/` rows in table (dynamic readdir — a new module without a row fails) | repo checkout |
| 3 | edge (field-integrity) | `no TBD cells, test-path populated` | No cell contains `TBD`/`?`/empty; every row's `test-path` column is a real `tests/` path or the literal `no-test` | inventory md on disk |

## Test Files

- `tests/docs/memoryInventory.test.js` — all three cases above.

## Verification Commands

```bash
yarn test tests/docs/memoryInventory.test.js
# Lint/typecheck: N/A — package.json defines no lint/typecheck script.
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Table columns exactly: `path | kind | owner | fallback | mirror | cache | import/export | flags | test-path` (kind ∈ reader|writer|both).
- [ ] Every discovered consumer beyond the required 15 is also listed (call-graph complete).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — read-only audit of existing source.
- Produces: `docs/AI_HANDOFF/inventory/memory-io-inventory.md` — table consumed by
  TASK-003 (harness checklist cross-reference) and by W1 planners; row key = repo-relative path.

---

## Discussion

### 2026-09-24 · planner · @slow (devin/swe-2)
Required-path list is the floor, not the ceiling: executor must follow imports from
`src/cli/commands/memory.js`, `route-task.mjs`, `reinject-context.mjs`, `session-episode.sh`
and add any additional memory reader/writer found (e.g. `src/core/runtimePaths.js`,
`src/core/fileOps.js`, `src/decision/*` if they touch records). `test-path` uses
`.cache/index/tests-map.json` where available; `no-test` is an explicit finding, not a gap.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
