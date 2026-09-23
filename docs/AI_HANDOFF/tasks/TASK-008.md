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
