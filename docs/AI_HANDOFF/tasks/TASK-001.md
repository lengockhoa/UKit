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

- 2026-09-25T18:37:10+07:00 · milestone: green-core01-core09 · last-green: vitest run tests/core/agentRuntime/eventStore.test.js — 13/13 pass · files: src/core/agentRuntime/eventStore.js, tests/core/agentRuntime/eventStore.test.js · drift: none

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

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (Exec001-2)
Status: PASS

SUMMARY: Extracted shared `parseJsonLines(raw, label)` helper (torn-tail discard + mid-file `journal_corrupt`) now used by both `parseJournalFile` and `readRecords`, so continuations/consumptions sidecars survive crash-torn tails and fail typed on corruption. `migrateJournal` per-file `readFile` wrapped → `EventStoreError('journal_missing')` on raced unlink.

TEST_PLAN_FOLLOWED: task §Test Cases — cases 1–5 (cases 2+4 merged into one test exercising both torn-tail recovery via recoverContinuations and mid-file corruption; case 5 via vi.spyOn on fs.readFile ENOENT).

FILES_CHANGED:
  - src/core/agentRuntime/eventStore.js: new `parseJsonLines`; `parseJournalFile` delegates to it; `readRecords` guarded (torn tail warn+discard, mid-file journal_corrupt); `migrateJournal` per-file read → journal_missing
  - tests/core/agentRuntime/eventStore.test.js: +3 tests (clean read; torn tail + mid-file corrupt via recoverContinuations/consumeContinuation; raced unlink ENOENT → journal_missing)

RED_OUTPUT: |
  FAIL  continuations > discards a crash-torn tail line; mid-file corruption throws typed
    SyntaxError at readRecords src/core/agentRuntime/eventStore.js:252:50 (JSON.parse on torn tail)
  FAIL  migrateJournal > raced unlink between readdir and readFile surfaces a typed error
    AssertionError: expected Error: ENOENT { code: 'ENOENT' } to match { name: 'EventStoreError', code: 'journal_missing' }
  Tests  2 failed | 11 passed (13)

VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/agentRuntime/eventStore.test.js
  result: 13 pass / 0 fail / exit 0
  output_excerpt: |
     ✓ tests/core/agentRuntime/eventStore.test.js (13 tests) 103ms
     Test Files  1 passed (1)
          Tests  13 passed (13)
  note: `yarn vitest` unavailable in worktree (no node_modules); ran main-tree vitest binary — Node resolves vitest upward from worktree. No eslint configured in repo (no eslint dep/bin); vitest is the verification surface.

Note: `journal_missing` chosen over `journal_corrupt` for raced unlink — matches readdir failure mapping (:348) and SPEC FR-002's "journal_missing|journal_corrupt" allowance.

---
