# TASK-006 — Deterministic write classification ADD/ENRICH/SUPERSEDE/NOOP/REVIEW (M02-06)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-020, FR-021, FR-022; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add `writeClassification.js` — deterministic classification of incoming
writes — and wire it into `mutateMemory` `op:'add'` so duplicates,
enrichments, supersessions, and conflicts resolve predictably; conflicts
and user-edited records land in a bounded REVIEW queue, never
auto-authoritative.

## Target Files

- `src/core/memory/writeClassification.js` (new) — exports
  `classifyWrite(candidate, existing, {now} = {}) → {action:'ADD'|'ENRICH'|
  'SUPERSEDE'|'NOOP'|'REVIEW', targetId?, reason}` and
  `REVIEW_QUEUE_MAX = 64`. Pure, no I/O. Normalization: lowercase +
  whitespace-collapse (same rule as store.js `normalizePatternText`).
  Rules in order:
  (a) same normalized text + scope + project_id, no new
      evidence/provenance/confidence delta → `NOOP`;
  (b) same key with new evidence/provenance/confidence → `ENRICH`
      (targetId set; merge evidence ≤MAX_EVIDENCE, bump revision);
  (c) `candidate.supersedes` non-empty → `SUPERSEDE` (each target must
      exist, not be the candidate itself, not already superseded — else
      `REVIEW` reason `'supersede-invalid'`);
  (d) same normalized text, different scope/project_id → `REVIEW`
      (`'scope-ambiguous'`);
  (e) contradiction heuristic — same `meta.signature`/`meta.subject` with
      different value/text, or negation-only text delta (`not `/`never `
      prefix flip) → `REVIEW` (`'contradiction'`);
  (f) matched target `created_by ∈ 'user'|'cli'` or `meta.userEdited` and
      `candidate.createdBy` differs → `REVIEW` (`'user-edit-conflict'`);
  else `ADD`.
- `src/core/memory/mutateMemory.js` — `op:'add'` passes
  `classifyAdd = classifyWrite` (replacing the passthrough default) and
  applies the action inside the same locked write: `NOOP` →
  `{status:'duplicate', record:target}`; `ENRICH` → patch target
  (evidence merge, `revision+1`) → `{status:'ok', record:target,
  reason:'enriched'}`; `SUPERSEDE` → targets get `status:'archived'` +
  `superseded_by` + `reason:'superseded'`, new record added →
  `{status:'ok', record}`; `REVIEW` → candidate persisted with
  `status:'archived'` + `meta.review_status:'pending'` +
  `meta.review_reason` → `{status:'ok', record, reason:'review'}`;
  pending-review count ≥64 → `{status:'review-queue-full'}` (no write).
- `tests/core/writeClassification.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | identical normalized text+scope+project_id, no delta | `NOOP` → mutateMemory `{status:'duplicate'}` | seeded record |
| 2 | edge (ENRICH) | same key + new evidence ref | `ENRICH`; target evidence merged ≤8, `revision` bumped | seeded record |
| 3 | edge (SUPERSEDE) | `supersedes:[targetId]` valid | target `archived`+`superseded_by`+`reason:'superseded'`; new record active | seeded target |
| 4 | edge (REVIEW scope) | same text, different project_id | `REVIEW 'scope-ambiguous'`; stored `archived`+`review_status:'pending'`; `eligible()` denies it | seeded other-project record |
| 5 | edge (REVIEW user-edit) | target `created_by:'cli'`, writer `'agent'` | `REVIEW 'user-edit-conflict'` — user edit never silently superseded | seeded user record |
| 6 | edge (queue bound) | 64 pending REVIEW records exist, 65th REVIEW write | `{status:'review-queue-full'}`; no write | seeded queue |
| 7 | edge (supersede-invalid) | `supersedes` self-id / missing target / already-superseded | `REVIEW 'supersede-invalid'`, not a crash | 3 malformed inputs |
| 8 | unit (determinism) | same candidate+existing classified twice | identical action+reason both times | fixed fixture |

## Test Files

- `tests/core/writeClassification.test.js` (new) — cases 1–8.

## Verification Commands

```bash
yarn vitest run tests/core/writeClassification.test.js tests/core/mutateMemory.test.js tests/core/memoryV2.test.js tests/core/memoryRetrieval.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: `writeClassification.js`/`mutateMemory.js` → new test file
+ `tests/core/mutateMemory.test.js`; recall-invisibility pinned via
memoryRetrieval (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] REVIEW records never recall-eligible (`status:'archived'` +
      `eligible()` deny) and never auto-promoted.
- [ ] Classification pure + deterministic: same inputs → same action.
- [ ] Review queue bounded at 64; overflow is a typed result, not silent
      drop or auto-approve.

## Dependencies

- TASK-004 (mutateMemory `classifyAdd` hook + ops)

## Interfaces

- Consumes: `mutateMemory` `classifyAdd` injection point (TASK-004);
  `records` enums `RECORD_REASONS`/`MAX_EVIDENCE` (TASK-001).
- Produces: `classifyWrite(candidate, existing, {now}) → {action,
  targetId?, reason}`; `REVIEW_QUEUE_MAX`; REVIEW record convention
  (`status:'archived'` + `meta.review_status:'pending'` +
  `meta.review_reason`) — the review-queue listing contract for any future
  UI/CLI surface.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
REVIEW uses `status:'archived'` + meta marker instead of a new status enum
— the fixed RECORD_STATUSES enum would need a schema bump and `eligible()`
already denies non-active (SPEC §14). Contradiction detection is
deliberately heuristic (signature/subject + negation flip) — deterministic
per blueprint; semantic contradiction via decision-plane is W5 EXP.
`ENRICH` merges evidence bounded at MAX_EVIDENCE — unbounded merge would
grow the doc silently.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (CorporateSnail) / RED_OUTPUT: `Error: Failed to load url ../../src/core/memory/writeClassification.js ... Does the file exist?`
- Status: done — all 8 required cases PASS; verification suite green.
- Files: `src/core/memory/writeClassification.js` (new: `classifyWrite`, `REVIEW_QUEUE_MAX=64`, `mergeEvidence`); `src/core/memory/mutateMemory.js` (default `classifyAdd=classifyWrite`; NOOP→duplicate, ENRICH→evidence-merge+revision bump `{reason:'enriched'}`, SUPERSEDE→archive all `targetIds`, REVIEW→archived+`meta.review_status:'pending'`+`review_reason`, queue-full→`review-queue-full`); `src/core/memory/recordStore.js` (`evidence` added to PATCHABLE_FIELDS); `tests/core/writeClassification.test.js` (new, cases 1–8).
- Notes: REVIEW candidates persist with `supersedes` stripped so malformed self-supersede payloads validate instead of throwing; user-edit-conflict checked on same-key matches and supersede targets before ENRICH/SUPERSEDE; classification is pure/deterministic (case 8 pins identical output).
- Verify: `yarn vitest run tests/core/writeClassification.test.js tests/core/mutateMemory.test.js tests/core/memoryV2.test.js tests/core/memoryRetrieval.test.js` → 49/49 pass; `git diff --check` clean; adjacent suites (recordStoreDurability, memoryRecordsSchema, memoryPolicy) 41/41 pass.
- Changes UNCOMMITTED.
## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 — EXECUTOR_MODEL: devin/swe-2 (same tier; standing Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override, human-approved 2026-09-25 applies)
- VERIFICATION_RERUN: `yarn vitest run tests/core/writeClassification.test.js tests/core/mutateMemory.test.js tests/core/memoryV2.test.js tests/core/memoryRetrieval.test.js` → 49/49 PASS (re-run by reviewer); `git diff --check` clean.
- FINDINGS:
  - Rules (a)–(f) implemented in spec order; supersede validation precedes key matching so malformed `supersedes` can never fall through to ADD — correct.
  - REVIEW records persist `status:'archived'` + `meta.review_status:'pending'` + `review_reason`; `eligible()` denies non-active — never recall-eligible, never auto-promoted. Queue bound 64 enforced inside the lock; overflow returns typed `review-queue-full` with no write.
  - `evidence` added to `PATCHABLE_FIELDS` so ENRICH merge persists; merge bounded at MAX_EVIDENCE with existing-entry precedence.
  - MINOR (non-blocking): a confidence/provenance-only delta triggers ENRICH but the patch applies only merged evidence + revision bump — the new confidence/provenance value is not written to the target. Spec §Test Cases only requires evidence merge + revision bump; noted for a future refinement.
  - MINOR (non-blocking): SUPERSEDE accepts targets with any non-archived status (e.g. `forgotten`); spec only requires exist/not-self/not-already-superseded.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C58 precedent). Reviewer independently re-ran Verification Commands.
