# TASK-003 — Typed loader result states (M01-03)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Replace the "everything is `[]`" loader contract with typed states
(`ok|empty|missing|corrupt|disabled|migrating`) across `recordStore`,
`storeV2`, `storeV2Loader`, and `userMemory`, so corrupt stores are
distinguishable from empty ones and never trigger blind fallback or empty
writes on the read path.

## Target Files

- `src/core/memory/recordStore.js` — `readRecordStore` returns
  `{records, invalidSkipped, state}`: `'missing'` (ENOENT/null doc),
  `'corrupt'` (parse failure — today `invalidSkipped:1` path), `'empty'`
  (parsed, zero usable records), `'ok'` (≥1 record). Existing
  `{records, invalidSkipped}` shape preserved (additive field). No write on
  any read path — corrupt bytes stay byte-identical.
- `src/core/memory/storeV2.js` — add `loadRecordsDetailed(projectRoot)` →
  `{state, records}` wrapping `loadRecords`: `memoryV2.enabled===false` →
  `'disabled'`; auto-migration in-flight/failed → `'migrating'`; otherwise
  delegate `state` from `readRecordStore`. Existing `loadRecords` keeps its
  `record[]` signature (delegates to detailed, returns `.records`).
- `src/core/memory/storeV2Loader.js` — `loadV2Records(projectRoot, filter)`
  now returns `{state, records}` (internal breaking change; callers updated
  in TASK-004). Dynamic-import failure → `{state:'missing', records:[]}`;
  `queryRecords` absent → `'missing'`. Add `loadUserRecordsDetailed({homeDir})`
  to `src/core/memory/userMemory.js` → `{state, records}` via
  `readRecordStore` state (no `disabled`/`migrating` — user layer has no v1
  migration).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | valid records.json | `readRecordStore` → `state:'ok'`, records present; `loadV2Records` → `{state:'ok'}` | tmp store with 1 valid record |
| 2 | edge (missing) | ENOENT records.json | `state:'missing'`, `records:[]` | empty tmp dir |
| 3 | edge (corrupt) | malformed JSON | `state:'corrupt'`, `records:[]`, **file bytes unchanged after read** | tmp file with `{not json` |
| 4 | edge (empty) | `{schemaVersion:2, records:[]}` | `state:'empty'` | tmp store, empty doc |
| 5 | edge (disabled) | `memoryV2.enabled:false` in config | `loadV2Records` → `{state:'disabled', records:[]}` | tmp config.json disabling v2 |
| 6 | unit | `loadUserRecordsDetailed` states | ok/missing/corrupt propagate | tmp homeDir user store |

## Test Files

- `tests/core/memoryLoaderStates.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/core/memoryLoaderStates.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/migrateLegacy.test.js
git diff --check
```

Lint/typecheck: N/A — no lint/typecheck script in package.json.
Test selection: tests-map has no entries for `recordStore.js`/`storeV2.js`/
`storeV2Loader.js`; `userMemory.js` → `tests/core/userMemory.test.js`;
adjacent suites `memoryV2`/`migrateLegacy` added because `loadRecords` and
migration wrap the changed functions.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Corrupt store: `state:'corrupt'`, zero records, file bytes unchanged,
      no write attempted (W0 `corruptStore` invariant preserved).
- [ ] Existing `loadRecords`/`readRecordStore` callers compile unchanged
      (additive `state` field; `loadV2Records` callers are updated only in
      TASK-004 — flag any missed caller in Executor Report).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — but TASK-004 depends on this task's `loadV2Records` signature.

## Interfaces

- Consumes: `fileOps.readJsonIfExists`, `runtimeConfig.loadRuntimeConfig`,
  existing `storeV2.queryRecords`.
- Produces: `readRecordStore(path)` → `{records, invalidSkipped, state}`;
  `storeV2.loadRecordsDetailed(projectRoot)` → `{state, records}`;
  `loadV2Records(projectRoot, filter)` → `{state, records}` (**new return
  type** — TASK-004 must update `retrieval.js` callers);
  `userMemory.loadUserRecordsDetailed({homeDir})` → `{state, records}`.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
`loadV2Records` return-type change is deliberate (blueprint M01-03: typed
result instead of `[]` for every state). All current callers live in
`retrieval.js` + `codeintel/analogy.js` — TASK-004 owns retrieval; executor
must check `analogy.js` and adapt it (treat non-`ok` as memory-unavailable)
or flag drift in Progress.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (DrunkPartridge)
- RED_OUTPUT: `Tests 6 failed (6)` — `loadRecordsDetailed is not a function`, `loadUserRecordsDetailed is not a function`, `state` undefined on `readRecordStore`/`loadV2Records` results.
- Status: `pending_review`

### Changes
- `recordStore.js`: `readRecordStore` returns additive `state` — `missing` (ENOENT/null), `corrupt` (parse throw), `empty` (0 usable), `ok` (≥1). No write on read path.
- `storeV2.js`: `ensureMigrated` now returns `{inFlight, failed}` (map stores `{promise, failed}` entries); new `loadRecordsDetailed(projectRoot)` → `{state, records}` with `disabled`/`migrating`/delegated states; `loadRecords` delegates to it (unchanged `record[]` signature).
- `storeV2Loader.js`: `loadV2Records` → `{state, records}`; import failure or missing `queryRecords`/`loadRecordsDetailed` → `missing`; filter applied over detailed records.
- `userMemory.js`: new `loadUserRecordsDetailed({homeDir})` → `{state, records}` (no disabled/migrating).
- `codeintel/analogy.js`: adapted to new return type — non-`ok` treated as memory-unavailable.
- New `tests/core/memoryLoaderStates.test.js` (6 cases).

### Verification
- `vitest run tests/core/memoryLoaderStates.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/migrateLegacy.test.js` → 37/37 PASS.
- `vitest run tests/core/analogy.test.js` → 9/9 PASS.
- `git diff --check` → clean.

### Notes / drift flags
- `retrieval.js:186` (`queryV2Records`) still treats `loadV2Records` as `record[]` — owned by TASK-004 per plan; flagged here per acceptance criteria. Its mock in `tests/core/memoryRetrieval.test.js` also returns a bare array.
- `loadRecords` behavior change: now returns `[]` when `memoryV2.enabled===false` (previously ran migration+read regardless) — matches `cli/commands/memory.js` intent and spec.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md) recorded and proceeded.
- VERIFICATION_RERUN: PASS — `vitest run tests/core/memoryLoaderStates.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/migrateLegacy.test.js` → 37/37; `tests/core/analogy.test.js` → 9/9; `git diff --check` clean.
- FINDINGS:
  - `readRecordStore` states additive and correct; corrupt path returns before any write — byte-identical invariant preserved.
  - `loadRecordsDetailed` disabled/migrating/delegated states correct; concurrent `ensureMigrated` callers await the same promise then read normally — no race.
  - `loadV2Records` filter replicates `queryRecords` semantics exactly (type/scope/status/projectId); `analogy.js` correctly treats non-`ok` as memory-unavailable.
  - Minor (non-blocking): `retrieval.js:186` still consumes old `record[]` signature — explicitly owned by TASK-004; executor flagged it per acceptance criteria.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C57 precedent). Reviewer independently re-ran Verification Commands.
