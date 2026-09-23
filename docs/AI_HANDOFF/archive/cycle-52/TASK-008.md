# TASK-008 — M04.2 learning candidates: observation → scoped candidate (report-only)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-016, FR-018; §7 (C11)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Normalize repeated corrections/suppressions/escalations/verification-gaps into observations and promote them to `LearningCandidate` records (C11) only after configured recurrence + cross-session evidence — report-only at `shadow`, manual promotion preserved.

## Target Files

- `src/core/memory/learningCandidates.js` (new) — `observeLearningSignal`, `maybeCreateCandidate`, `classifyCandidateScope`, `detectCandidateConflicts`; writes memoryV2 records with `provenance:'learning-candidate'`.
- `src/core/memory/store.js` — bridge: surface learning candidates through the existing pending-candidate listing (no second store).

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | 3 cross-session correction signals → candidate | `status:'proposed'` candidate with `scope`, `condition`, `proposedDelta`, `evidenceRefs` | repeated-signal fixture |
| 2 | edge (threshold) | 1–2 signals only, or single-session repeats | NO candidate created (recurrence + cross-session required) | sparse fixture |
| 3 | edge (scope-leak) | session-specific instruction signal | scope stays `session`; never promoted to project/user | session fixture |
| 4 | edge (conflict) | new candidate contradicts existing project constraint | conflict flagged; conditional refinement preferred; project outranks user | conflicting fixture |
| 5 | edge (authority) | unapproved candidate read by stable policy | ignored — never applied as a rule | pending candidate |

## Test Files

- `tests/core/learningCandidates.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/learningCandidates.test.js tests/core/memoryV2.test.js tests/core/patternCandidates.test.js tests/core/patternProposals.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Recurrence + cross-session gate enforced; scope classification prevents leakage.
- [ ] Promotion stays manual; unapproved candidates never affect policy.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `learning.candidates` config)

## Interfaces

- Consumes: `storeV2` `addRecord`/`queryRecords`/`updateRecord`, `createRecord` (`src/core/memory/`); `config.learning.candidates` (TASK-001).
- Produces: `observeLearningSignal(projectRoot,signal)`, `maybeCreateCandidate(projectRoot)→candidate|null`, `classifyCandidateScope(signal)→'session'|'project'|'user'`, `detectCandidateConflicts(candidate,existing)→conflicts[]`; memoryV2 records `provenance:'learning-candidate'`.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:W2T008 (feature-implementer)
- Status: PASS

### RED_OUTPUT

```
$ vitest run tests/core/learningCandidates.test.js
 FAIL  tests/core/learningCandidates.test.js [ tests/core/learningCandidates.test.js ]
Error: Failed to load url ../../src/core/memory/learningCandidates.js (resolved id: ../../src/core/memory/learningCandidates.js) in tests/core/learningCandidates.test.js. Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
```

### Verification Output

```
$ yarn test tests/core/learningCandidates.test.js tests/core/memoryV2.test.js tests/core/patternCandidates.test.js tests/core/patternProposals.test.js
 ✓ tests/core/memoryV2.test.js (10 tests) 31ms
 ✓ tests/core/learningCandidates.test.js (10 tests) 53ms
 ✓ tests/core/patternCandidates.test.js (11 tests) 66ms
 ✓ tests/core/patternProposals.test.js (4 tests) 28ms
 Test Files  4 passed (4)
      Tests  35 passed (35)
```

### Files changed

- `src/core/memory/learningCandidates.js` (new) — `observeLearningSignal`, `maybeCreateCandidate`, `classifyCandidateScope`, `detectCandidateConflicts`; memoryV2 records `provenance:'learning-observation'` / `'learning-candidate'`; gated by `learning.candidates.stage` ('off' → zero writes); recurrence (`minOccurrences`, default 3) + cross-session (`minSessions`, default 2) gate; conservative scope (any session signal → 'session'); target/value contradiction conflicts with `outranked` + `conditional-refinement`.
- `src/core/memory/store.js` — bridge: `listPendingPatternCandidatesV2` surfaces proposed learning candidates (C11 'proposed' → 'pending'); `patternCandidateFromRecord` maps C11 fields; `resolvePatternCandidateV2` keeps `meta.status` in sync on approve/reject (manual promotion preserved).
- `tests/core/learningCandidates.test.js` (new) — 10 tests covering all 5 §Test Cases.

### Note

`minSessions` is not in the TASK-001 config schema; read defensively from `learning.candidates.minSessions` with default 2 (matches `learning.proposals.minSessions` convention). Observations use `derived_fact` type (not `episode`) so they never surface as fake session items in memory listings.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/core/learningCandidates.test.js tests/core/memoryV2.test.js tests/core/patternCandidates.test.js tests/core/patternProposals.test.js
  result: 35 pass / 0 fail (4 files, fresh run on main)
TEST_PLAN_COVERAGE: all-followed — 5/5 §Test Cases implemented across 10 tests (happy path + idempotency; threshold; single-session; scope-leak pin; conflict/outranked; authority). RED_OUTPUT is a real vitest failure (module-not-found, non-zero exit).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/memory/store.js:633 — approving a learning candidate always promotes to `type:'project_rule', scope:'repo'` and mirrors text into project conventions (store.js:724-738), so a `user`- or `session`-scoped candidate silently escalates scope on manual approval. Scope is visible in the pending listing (`scope` field) so a human sees it, but consider preserving `meta.scope` on promotion or warning in CLI output.
    - file: src/core/memory/learningCandidates.js:82-86 — `minSessions` is read from `learning.candidates.minSessions` but is absent from the TASK-001 config schema (runtimeConfig.js:428,1003-1009), so it is unvalidated; defensive default 2 is correct, but the schema should gain the key for parity with `learning.proposals.minSessions`.
    - file: src/core/memory/learningCandidates.js:186 — `maybeCreateCandidate` scans `queryRecords(projectRoot, {})` unfiltered (all records, all projects) and returns after the first eligible group; fine at current scale and per the declared `→candidate|null` contract, but repeated calls are needed to drain multiple eligible signatures.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: FR-016/FR-018 fully traced: recurrence+cross-session gate, conservative scope, conditional-refinement conflicts, manual promotion via existing pending flow, unapproved candidates never read as policy (verified by test asserting zero project_rule/conventions). Executor model equals reviewer model — see Model-Tier Guard Override below.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: single-model harness — devin/swe-2 is the only model available on this harness, so executor and reviewer cannot differ.
APPROVED: 2026-09-23 for C52 (recorded in docs/AI_HANDOFF/PLAN.md)
SCOPE: TASK-008 review, batch 5 of C52 Phase 4.
