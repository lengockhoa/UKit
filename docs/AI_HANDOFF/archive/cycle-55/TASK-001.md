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

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec001 (feature-implementer, worktree .worktrees/task-001)

RED_OUTPUT: |
  $ ../../node_modules/.bin/vitest run tests/docs/memoryInventory.test.js
  (yarn test initially failed: worktree has no node_modules; fixed by symlinking
  node_modules/.bin → main repo, then `yarn test` works verbatim)
  Test Files  1 failed (1)
       Tests  4 failed (4)   — ENOENT docs/AI_HANDOFF/inventory/memory-io-inventory.md

Verification Output: |
  $ yarn test tests/docs/memoryInventory.test.js
  $ vitest run tests/docs/memoryInventory.test.js
   ✓ tests/docs/memoryInventory.test.js (4 tests) 6ms
   Test Files  1 passed (1)
        Tests  4 passed (4)
  Done in 0.41s.
  Lint/typecheck: N/A — package.json defines no lint/typecheck script.
  git status: only the two new files; no modifications under src/, template_project/, bin/, manifests/.

Status: PASS

Note: |
  Table has 26 rows: the 15 required paths + 11 discovered consumers
  (doctor.js, metrics.js, status.js, codeintel/analogy.js, learning/patternProposals.js,
  fileOps.js, runtimePaths.js, userPaths.js, token-utils.mjs, skill-router.sh,
  .omp/hooks/pre/ukit-bridge.js). Audited-but-not-consumers recorded below the table:
  runtimeConfig.js (flags only), src/decision/* (grep-verified zero memory refs),
  cli/index.js (dispatch only), .codex/.omp docs (prose only). test-path values taken
  from .cache/index/tests-map.json where present, else nearest covering suite;
  recordStore.js has no direct test file → mapped to tests/core/memoryV2.test.js
  (exercises it via storeV2/userMemory). kind for pure helpers: hygiene.js = writer
  (transform feeding persist), path/schema helpers = both — convention documented in
  the doc preamble.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model host — standing human-approved Model-Tier Guard Override in PLAN.md; proceeded per override)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/docs/memoryInventory.test.js
  result: 4 pass / 0 fail (vitest run, 6ms)
TEST_PLAN_COVERAGE: all-followed — 3 required cases implemented (required-paths, orphan-module, field-integrity) + column-set test; RED_OUTPUT shows real ENOENT failures pre-implementation
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: docs/AI_HANDOFF/inventory/memory-io-inventory.md:44 — "Audited, not memory record consumers" omits src/core/codeintel/compiler.js, which transitively consumes memory records via findAnalogies (compiler.js:251 pushes packet.memory entries). Not a direct reader/writer so the table is correct, but the audit-trail section should name it for completeness.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Independently re-verified: all 11 src/core/memory modules on disk match table rows; grep sweep of src/ + template_project/ found no unlisted direct consumer (doctor/metrics/status/analogy/patternProposals/fileOps/runtimePaths/userPaths + 6 template files all present); reinject-context.mjs user.json claim confirmed at line 1005; route-task.mjs v2 lane confirmed at line 5681. kind=both convention for path/IO helpers is documented in the doc preamble. No source edits — read-only audit as scoped.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host (devin/swe-2) — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C55 precedent). Reviewer independently re-ran Verification Commands.
