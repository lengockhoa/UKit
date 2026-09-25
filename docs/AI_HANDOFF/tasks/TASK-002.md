# TASK-002 — Guarded RMW completion + generation monotonicity (M04-J1a)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, FR-005; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove and close the guarded read-modify-write contract end to end: every
write to project/user `records.json` funnels through `mutateMemory` →
`mutateRecordStore` under the shared file lock; `generation` is strictly
`prior+1` per persisted write; multi-process bursts lose zero updates;
crash mid-write is all-or-nothing.

## Target Files

- `src/core/memory/recordStore.js` — verify/ensure `generation` passed to
  `writeRecordStore` is `prior.generation + 1` (never caller-supplied
  backwards); add explicit assertion/comment; keep quarantine + lock
  contract unchanged.
- `src/core/memory/mutateMemory.js` — audit only; edit only if a guard
  gap is found (e.g. an op path that skips tombstone/idempotency).
- `src/core/memory/storeV2.js`, `src/core/memory/userMemory.js`,
  `src/core/memory/store.js`, `src/core/memory/deltaOverlays.js`,
  `src/core/memory/learningCandidates.js` — audit only; edit only if a
  direct `writeRecordStore`/`writeJson` bypass on the records path is
  found (route it through `mutateMemory`).
- `tests/core/memoryRmwStress.test.js` (new) — cases 3–6.
- `tests/core/recordStoreDurability.test.js` — extend: generation
  monotonicity + write-path guard (cases 1–2).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (guard) | static scan: no module outside `recordStore.js`/`mutateMemory.js` writes the records path | zero bypass hits (allowlist asserted) | repo source tree |
| 2 | unit (generation) | two sequential persisted mutations | generation increases by exactly 1 each time | temp store |
| 3 | integration (concurrent) | 2 child processes × 10 `mutateMemory` adds on one store | 20 records persisted, 0 lost, generation == start + 20 | temp project store |
| 4 | edge (crash) | kill writer between tmp write and rename | store readable; doc is pre- or post-write, never torn | fault-injection harness |
| 5 | edge (crash-journal) | kill between doc rename and journal append | doc committed; retried idempotency key does not duplicate | fault-injection harness |
| 6 | edge (mixed ops) | concurrent add+update+forget on same record | final state consistent; no resurrection of forgotten record | temp store |

## Test Files

- `tests/core/memoryRmwStress.test.js` (new) — cases 3–6.
- `tests/core/recordStoreDurability.test.js` — cases 1–2.

## Verification Commands

```bash
yarn vitest run tests/core/memoryRmwStress.test.js tests/core/recordStoreDurability.test.js tests/core/mutateMemory.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: tests-map.json maps `recordStore.js` →
`recordStoreDurability.test.js`, `mutateMemory.js` → `mutateMemory.test.js`;
new stress file added for multi-process cases.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Guard test proves no write bypass (SPEC FR-004).
- [ ] Generation strictly monotonic; 0 lost updates in multi-process
      burst; crash injection all-or-nothing (SPEC FR-005).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1, parallel with TASK-001 (disjoint files).

## Interfaces

- Consumes: `mutateRecordStore(recordsPath, mutate, opts)` and
  `mutateMemory(target, envelope)` — existing signatures unchanged.
- Produces: generation monotonicity guarantee relied on by TASK-003
  (index invalidation keys on generation) and TASK-004 (backup manifest
  records generation).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
W2 already built the lock+quarantine+journal machinery — this task is
hardening/proof, not redesign. The static guard test (case 1) is the
durable win: it fails CI the day anyone adds a `writeJson(recordsPath)`
bypass. Crash-injection uses child-process kill at instrumented points;
if a clean injection point doesn't exist, add a test-only hook env var
(`UKIT_TEST_CRASH_AT`) rather than weakening production code.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (BrilliantGoldfish)
- RED_OUTPUT: `3 failed | 11 passed` — case 2b backwards-generation (`expected 1 to be 6`), case 4 pre-rename crash hook missing (child exited 0), case 5 post-doc-write crash hook missing (child exited 0).
- AUDIT: no bypass found — `writeRecordStore` called only inside `recordStore.js`; `mutateRecordStore` called only from `mutateMemory.js`; `storeV2/userMemory/deltaOverlays/learningCandidates/migrate` all persist via `mutateMemory` (journal/marker/legacy `writeJson` targets are not the records path). No edits to audited files.
- CHANGES: `recordStore.js` — `writeRecordStore` now persists `max(supplied, on-disk prior).generation + 1` (monotonic, stale-caller safe); `mutateRecordStore` documents the generation contract + `UKIT_TEST_CRASH_AT=post-doc-write` hook. `fileOps.js` — `UKIT_TEST_CRASH_AT=pre-rename` hook before rename in `writeFileAtomic`.
- TESTS: `recordStoreDurability.test.js` +3 (static guard scan, sequential generation, backwards-generation clamp); `memoryRmwStress.test.js` new (cases 3–6: 2×10 multi-process burst → 20 records/gen 20; pre-rename kill → never torn; post-doc-write kill → idem retry dedupes via meta.idem; concurrent add+update+forget → consistent, no resurrection).
- VERIFY: `vitest run` 3 files → 24/24 PASS; adjacent suites (memoryV2, userMemory, memoryWritersGuard, memoryMigration) 31/31 PASS; `git diff --check` clean.
- NEXT_STATUS_FOR_INDEX: pending_review

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; proceeding under standing
  Model-Tier Guard Override (PLAN.md, OVERRIDE_APPROVED_BY: human).
- VERIFICATION_RERUN: PASS — `yarn vitest run tests/core/memoryRmwStress.test.js
  tests/core/recordStoreDurability.test.js tests/core/mutateMemory.test.js`
  → 24/24 PASS (3.11s); `git diff --check` clean.
- FINDINGS:
  - Generation clamp `max(supplied, on-disk prior) + 1` in `writeRecordStore`
    is correct and stale-caller safe; `mutateRecordStore` passes the
    lock-read `prior.generation`, so the common path stays `prior+1`.
  - Crash hooks (`UKIT_TEST_CRASH_AT=pre-rename` in `writeFileAtomic`,
    `post-doc-write` in `mutateRecordStore`) are env-gated test-only exits —
    no production behavior change; matches planner's sanctioned approach.
  - `mutateMemory` no-op restore early-return correctly skips `postWrite`
    (no journal append for a no-op) and `onCorrupt: 'quarantine-empty'` is
    scoped to `op === 'restore'` only — deliberate restore contract.
  - Static guard test (case 1) is line-regex based: it will not catch a
    bypass where the records path is passed via an aliased variable on a
    separate line. Acceptable as a tripwire; noted as minor, non-blocking.
  - Case 6 asserts `generation == 1 + persisted` — sound because all ops
    serialize under one lock; no lost-update window observed.
- NEXT_STATUS_FOR_INDEX: done

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
