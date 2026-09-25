# TASK-001 — eventStore: guard JSONL reads + migrateJournal per-file read

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make `readRecords` (continuations/consumptions JSONL sidecars) tolerate torn tails and fail typed on mid-file corruption; make `migrateJournal`'s per-file read typed instead of raw fs errors.

## Target Files

- `src/core/agentRuntime/eventStore.js` — `readRecords` (:252) per-line try/catch; `migrateJournal` (:333) wrap per-file readFile in typed error.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | reads a clean continuations.jsonl | returns parsed records array | tmp dir, 2 valid JSONL lines |
| 2 | edge (torn tail) | last line truncated JSON w/o newline | valid lines returned, torn tail discarded | `{"a":1}\n{"b` |
| 3 | edge (mid-file corrupt) | corrupt line NOT last | throws EventStoreError 'journal_corrupt' | `{bad}\n{"a":1}\n` |
| 4 | regression | recoverContinuations on crash-torn file | no SyntaxError; recovers valid records | fixture from #2 via recoverContinuations |
| 5 | regression | migrateJournal raced unlink | throws EventStoreError typed, not raw ENOENT | mock fs.readFile rejecting ENOENT after readdir lists file |

## Test Files

- `tests/core/agentRuntime/eventStore.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/eventStore.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `readRecords(file)` keeps signature, returns parsed valid lines; `EventStoreError('journal_corrupt'|'journal_missing', detail)` reused — no new codes.

---

## Discussion

(chưa có comment)

---
