# TASK-008 — Module writers via mutateMemory: learningCandidates + deltaOverlays (M02-01/M02-04 callsites)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-026, FR-027; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Route the two autonomous writer modules through `mutateMemory` with
idempotency keys and correct trust tiers, so observation/candidate/overlay
records get guard coverage, tombstone checks, and classification like every
other write — stage gating and authority semantics unchanged.

## Target Files

- `src/core/memory/learningCandidates.js` — `observeLearningSignal` →
  `mutateMemory({kind:'project'}, {op:'add', payload, idempotencyKey:
  'obs:'+signalHash, actor:'learning'})` with `trust_tier:'observation'`;
  `maybeCreateCandidate` → `op:'add'` with `idempotencyKey:
  'cand:'+signature` and `trust_tier:'candidate'`. Stage gating
  (`learning.candidates.stage`) unchanged — 'off' still means zero writes.
  NEVER-THROWS contract preserved: `rejected`/`conflict`/`corrupt` results
  map to `null` returns.
- `src/core/memory/deltaOverlays.js` — `registerOverlay` → `mutateMemory`
  `op:'add'` with `idempotencyKey:'ov:'+overlay.id`,
  `trust_tier:'candidate'`; `persistOverlayStatus`/`rollbackOverlay` →
  `op:'update'` with `expectedRevision` from the fetched record (conflict →
  typed null/false per existing contract); approved overlays get
  `trust_tier:'verified'` on the approval transition. Stage gating +
  rollback-always-live semantics unchanged.
- `tests/core/memoryWritersGuard.test.js` (new) — all cases below:
  observation/candidate trust tiers; secret-bearing signal rejected (no
  record); idempotent re-observe → single record; register via mutateMemory
  (idempotent re-register → single record); approval sets
  `trust_tier:'verified'`; conflict on stale expectedRevision → no write.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | observeLearningSignal at stage 'shadow' | observation record with `trust_tier:'observation'`, provenance unchanged | tmp project, config stage shadow |
| 2 | edge (secret signal) | signal text contains `ghp_…` | no record written; returns null (never-throws preserved) | stage shadow + synthetic token |
| 3 | edge (idempotent) | same signal observed twice | one observation record (journal `obs:` key) | stage shadow |
| 4 | unit (happy) | maybeCreateCandidate after threshold | candidate record `trust_tier:'candidate'`, `meta.status:'proposed'` | seeded observations |
| 5 | edge (overlay register idempotent) | registerOverlay twice same overlay.id | one record (`ov:` journal key) | stage canary |
| 6 | unit (happy) | approvePatternProposal on proposed candidate | record transitions to `trust_tier:'verified'` | seeded proposed candidate |
| 7 | edge (conflict) | persistOverlayStatus with stale expectedRevision | conflict returned, no write performed | record mutated after fetch |
## Test Files

- `tests/core/memoryWritersGuard.test.js` (new) — cases 1–7.

## Verification Commands

```bash
yarn vitest run tests/core/learningCandidates.test.js tests/core/deltaOverlays.test.js tests/core/patternProposals.test.js tests/core/mutateMemory.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: `learningCandidates.js`/`deltaOverlays.js` → tests-map
`tests/core/learningCandidates.test.js` + `tests/core/deltaOverlays.test.js`;
`patternProposals.test.js` pins the shared candidate flow (≥1 file floor
satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Stage gating unchanged: 'off' → zero writes; rollbackOverlay live at
      every stage.
- [ ] Non-approved candidates/observations/overlays remain
      non-authoritative (trust tier + provenance + eligible() deny).
- [ ] NEVER-THROWS contracts preserved — guard/store failures map to
      typed null/false, not exceptions.

## Dependencies

- TASK-004 (mutateMemory ops + trust_tier payload fields via TASK-001)

## Interfaces

- Consumes: `mutateMemory({kind:'project'}, {op:'add'|'update', payload,
  idempotencyKey, expectedRevision, actor})` (TASK-004); `trust_tier`
  record field (TASK-001).
- Produces: `(none)` — terminal callsite rewiring; trust-tier conventions

### 2026-09-25 · planner · devin/swe-2 (budget validator)
Validator initially flagged 4 target files; resolved by consolidating new
coverage into `tests/core/memoryWritersGuard.test.js` instead of editing
both existing module test files — existing files remain in Verification
Commands as regression, not targets.
  (`observation`/`candidate`/`verified`) relied on by SPEC §12 acceptance.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
These modules already call `storeV2.addRecord`/`updateRecord`, which
TASK-004 re-routes through mutateMemory — this task adds the *semantic*
upgrades the blueprint requires: idempotency keys (signal hash, candidate
signature, overlay id), trust tiers, and conflict-safe status transitions.
If TASK-004's delegation already covers a callsite mechanically, the delta
here is keys+tiers+tests — do not duplicate the plumbing. `migrate.js` is
deliberately NOT in this task (owned by TASK-005).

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (ProtectiveFalcon) / RED_OUTPUT: `Tests 5 failed | 2 passed (7)` — trust_tier assertions, idempotent re-observe/re-register, persistOverlayStatus export all failed pre-implementation.

### Changes

- `src/core/memory/learningCandidates.js` — `observeLearningSignal` and
  `maybeCreateCandidate` now write via `mutateMemory` op:'add' with
  `actor:'learning'`, `trustTier:'observation'`/`'candidate'`, and
  idempotency keys `obs:sha1(signature|sessionId)` / `cand:projectId|signature`.
  `classifyAdd` overridden to ADD: recurring signals share meta.signature
  with different text, which generic classification REVIEW-archives as
  'contradiction' — dedupe is the journal + signature scan instead.
  rejected/conflict/corrupt/throws → null (NEVER-THROWS preserved).
- `src/core/memory/deltaOverlays.js` — `registerOverlay` via mutateMemory
  op:'add' with `ov:<overlay.id>` key (re-register returns the existing
  record — single record per spec); `persistOverlayStatus` (now exported)
  and `rollbackOverlay` via op:'update' with `expectedRevision` from the
  fetched record — conflict → null, no write. `persistOverlayStatus`
  accepts `{expectedRevision}` override; status 'approved' sets
  `trust_tier:'verified'`; registerOverlay stamps 'verified' for
  pre-approved overlays, 'candidate' otherwise.
- `src/core/memory/recordStore.js` — added `'trust_tier'` to
  PATCHABLE_FIELDS so approval transitions can promote the tier.
- `src/core/memory/store.js` — `resolvePatternCandidateV2` approve path
  sets `trust_tier:'verified'` on the promoted record (test case 6).
- `tests/core/memoryWritersGuard.test.js` — new, cases 1–7.

### Verification

- `vitest run tests/core/learningCandidates.test.js tests/core/deltaOverlays.test.js tests/core/patternProposals.test.js tests/core/mutateMemory.test.js` → 44 passed.
- `tests/core/memoryWritersGuard.test.js` → 7 passed.
- Adjacent: memoryRecordsSchema/memoryLifecycle/memoryRetrieval/memoryPolicy/memoryMigration → 68 passed.
- `git diff --check` → clean.

- Stage gating unchanged ('off' → null/[] before any write); rollbackOverlay live at every stage; unapproved records keep non-authoritative tiers + provenance.

---

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard
  Override (PLAN.md §Model-Tier Guard Override, human-approved) applies.
- VERIFICATION_RERUN: PASS — `vitest run` on the 4 listed suites +
  memoryWritersGuard.test.js → 51 passed (5 files); `git diff --check` clean.
- FINDINGS:
  - `classifyAdd: () => ({action:'ADD'})` override on observe/candidate writes
    is correct and well-scoped: recurring signals share meta.signature with
    differing text, so generic classifyWrite would REVIEW-archive them as
    'contradiction'. Guard still runs after classification (mutateMemory
    step 5→6 order), so secret-bearing signals are still rejected — test 2
    proves it. Tombstone + idempotency checks run before classification, so
    the override cannot resurrect purged data or duplicate journal hits.
  - `registerOverlay` deliberately has NO classifyAdd override — overlay text
    is deterministic per overlay.id and the `ov:` journal key + existing-scan
    dedupe covers it; correct asymmetry.
  - `persistOverlayStatus`/`rollbackOverlay` use `expectedRevision` from the
    fetched record; conflict → null, no write (test 7). `trust_tier` added to
    PATCHABLE_FIELDS enables the 'verified' promotion on approval; store.js
    approve path stamps it too.
  - Minor (non-blocking): re-registerOverlay now returns the existing record
    unchanged instead of merging meta — matches the task's "single record"
    spec; behavior change is intentional and test-pinned.
  - NEVER-THROWS preserved: all mutateMemory failures map to typed
    null/false; stage gating ('off' → null/[]) checked before any write.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C58 precedent). Reviewer independently re-ran Verification Commands.
