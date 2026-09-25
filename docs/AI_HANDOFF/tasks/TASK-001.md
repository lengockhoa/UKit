# TASK-001 — Versioned record schema extension + fail-safe normalization (M02-03a)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003; §7; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend the v2 record schema additively (evidence refs, lineage, `valid_from`,
`revision`, `trust_tier`, `reason`) and make normalization fail safe: an
unknown status or record-level `schema_version` must never coerce to
`'active'` (current fail-open at records.js:132).

## Target Files

- `src/core/memory/records.js` — add `RECORD_TRUST_TIERS`
  (`'verified'|'legacy-unverified'|'candidate'|'observation'`),
  `RECORD_REASONS` (`'manual'|'migration'|'promotion'|'superseded'|'expired'|
  'purged'|'review'|'unknown-status'`), `SCHEMA_VERSION_RECORD = 2`,
  `EVIDENCE_KINDS` (`'file'|'command'|'ledger'|'manual'|'import'`),
  `MAX_EVIDENCE = 8`, `MAX_LOCATOR = 512`. `validateRecord` checks the new
  fields when present: evidence entries `{kind, locator, observed_at,
  fingerprint?, trust_tier}` (locator non-empty string ≤512, observed_at
  epoch ms, kind/trust_tier in enums); `valid_from` epoch ms|null;
  `revision` int ≥1; `supersedes` array of `mem_*` ids NOT containing own
  id; `superseded_by` `mem_*` id|null; `trust_tier`/`reason` in enums.
  `createRecord` accepts optional `evidence`, `validFrom`, `revision`,
  `supersedes`, `supersededBy`, `trustTier`, `reason` kwargs (defaults:
  `[]`, `null`, `1`, `[]`, `null`, `'verified'`, `'manual'`). `normalizeRecord`
  keeps signature `raw → record|null`; unknown `status` → `'archived'` +
  `meta.unknown_status` (≤64 chars) + `reason:'unknown-status'`; raw
  `schema_version > SCHEMA_VERSION_RECORD` → same fail-safe; invalid
  evidence/self-supersede → `null`. Records lacking new fields get defaults
  (roundtrip-stable).
- `tests/core/memoryRecordsSchema.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | createRecord with evidence + lineage kwargs | record carries `evidence`, `valid_from`, `revision:1`, `supersedes`, `trust_tier:'verified'`, `reason:'manual'`; validate ok | valid input |
| 2 | edge (unknown status) | normalize `{status:'pending-review'}` | `status:'archived'`, `meta.unknown_status:'pending-review'`, `reason:'unknown-status'` — never `active` | raw record, otherwise valid |
| 3 | edge (invalid evidence) | evidence entry without `locator`; >8 entries; locator >512 | `validateRecord` errors / `normalizeRecord` → `null` | 3 malformed inputs |
| 4 | edge (self-supersede) | `supersedes` contains own id | `validateRecord` error; `normalizeRecord` → `null` | raw record |
| 5 | edge (boundary) | `valid_from` non-number; `revision:0`; `superseded_by` non-id string | each → validate error / normalize null | 3 malformed inputs |
| 6 | unit (roundtrip) | normalize old-shape record (no new fields) then re-normalize output | defaults applied; second normalize identical (idempotent) | v2 record without new fields |

## Test Files

- `tests/core/memoryRecordsSchema.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/core/memoryRecordsSchema.test.js tests/core/memoryV2.test.js tests/core/memoryLoaderStates.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: `records.js` has no tests-map entry → new test file is the
selection; `memoryV2.test.js` + `memoryLoaderStates.test.js` pin the
normalize/validate consumers (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Không regression ở suite liên quan (memoryV2, memoryLoaderStates,
      userMemory, migrateLegacy).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Unknown status/schema never becomes `active` (SPEC §10).
- [ ] `createRecord`/`normalizeRecord` signatures backward compatible —
      existing callers unchanged.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — self-contained schema module.
- Produces: `RECORD_TRUST_TIERS`, `RECORD_REASONS`, `EVIDENCE_KINDS`,
  `SCHEMA_VERSION_RECORD`, `MAX_EVIDENCE`, `MAX_LOCATOR`; extended
  `createRecord({…, evidence?, validFrom?, revision?, supersedes?,
  supersededBy?, trustTier?, reason?})`; `normalizeRecord` fail-safe
  behavior — consumed by TASK-003 (doc roundtrip), TASK-004 (mutateMemory
  payload validation), TASK-006 (supersede/reason codes), TASK-008 (trust
  tiers for candidates/observations/overlays).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Fail-safe choice: unknown status → `archived` (not drop) so data is
preserved but never recall-eligible — `eligible()` already denies non-active.
`meta.unknown_status` keeps the original label for review. Record-level
`schema_version` is optional; absent = v2 current. Doc-level schemaVersion
is TASK-003's concern, not this task's.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (LiteraryOx) / RED_OUTPUT: `Tests 13 failed (13)` on tests/core/memoryRecordsSchema.test.js before implementation.
- Implemented in `.worktrees/task-001/src/core/memory/records.js`: added `SCHEMA_VERSION_RECORD=2`, `RECORD_TRUST_TIERS`, `RECORD_REASONS`, `EVIDENCE_KINDS`, `MAX_EVIDENCE=8`, `MAX_LOCATOR=512`; extended `validateRecord` (evidence entries, valid_from, revision, supersedes/self-supersede, superseded_by, trust_tier, reason, schema_version); extended `createRecord` kwargs (evidence, validFrom, revision, supersedes, supersededBy, trustTier, reason) with spec defaults; `normalizeRecord` fail-safe — present-but-unknown `status` or `schema_version > SCHEMA_VERSION_RECORD` → `archived` + `meta.unknown_status` (≤64 chars) + `reason:'unknown-status'`; absent status still defaults to `active` (backward compat); new fields default on old-shape records, roundtrip idempotent.
- New test file `tests/core/memoryRecordsSchema.test.js` — cases 1–6 (13 tests).
- VERIFY: `vitest run tests/core/memoryRecordsSchema.test.js tests/core/memoryV2.test.js tests/core/memoryLoaderStates.test.js tests/core/userMemory.test.js tests/core/memoryMigration.test.js` → 43 passed, 0 failed; `git diff --check` clean.
- Changes left UNCOMMITTED in worktree `.worktrees/task-001`.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md) recorded and applied.
- VERIFICATION_RERUN: `yarn vitest run tests/core/memoryRecordsSchema.test.js tests/core/memoryV2.test.js tests/core/memoryLoaderStates.test.js` → 29 passed, 0 failed; `git diff --check` clean.
- FINDINGS:
  - Fail-safe correct: unknown `status` and `schema_version > SCHEMA_VERSION_RECORD` both → `archived` + `meta.unknown_status` (≤64 chars) + `reason:'unknown-status'`; absent status still defaults `active` (backward compat preserved).
  - `validateRecord` covers all new fields per spec: evidence shape/kind/locator≤512/observed_at/trust_tier, `valid_from`, `revision≥1`, `supersedes` mem_* ids + self-supersede rejection, `superseded_by`, `trust_tier`, `reason`, `schema_version` positive int.
  - `normalizeRecord` routes all new raw fields through `validateRecord` → invalid evidence/self-supersede/boundary values return `null` as required; defaults applied to old-shape records; roundtrip idempotent (test case 6).
  - `createRecord` kwargs additive with spec defaults; signature backward compatible.
  - Minor (non-blocking): non-integer `schema_version` (e.g. `2.5`, `'3'`) skips the fail-safe branch but is still caught by `validateRecord` → `null`; acceptable since it never becomes `active`.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C58 precedent). Reviewer independently re-ran Verification Commands.
