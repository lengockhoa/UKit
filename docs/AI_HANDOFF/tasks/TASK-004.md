# TASK-004 — diagnostics: guard loadJournal TOCTOU read

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`loadJournal`'s pre-read for the truncated-tail flag (:97) sits outside the try/catch and races `pathExists`; wrap it so raw fs errors can't escape the `DiagnosticsError` contract.

## Target Files

- `src/core/agentRuntime/diagnostics.js` — `loadJournal` (:95-100): wrap the :97 readFile in try/catch → typed `DiagnosticsError` or default `truncatedTail=false` then let guarded readJournal decide.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | journal exists and readable | loads events, correct truncatedTail | tmp dir with valid journal |
| 2 | edge (TOCTOU) | file deleted between pathExists and read | DiagnosticsError typed (not raw ENOENT) | mock fs.unlink race / rm after check |
| 3 | edge (EACCES) | journal file unreadable | DiagnosticsError typed | chmod 000 journal file |
| 4 | regression | caller's `err instanceof EventStoreError`/DiagnosticsError mapping | no bare Error escapes loadJournal | fixture from #2 |

## Test Files

- `tests/core/agentRuntime/diagnostics.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/diagnostics.test.js tests/core/diagnostics.test.js tests/audit/diagnosticsRender.test.js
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
- Produces: `loadJournal(dir, operationId)` — still returns events or throws `DiagnosticsError`; no raw fs errors.

---

## Discussion

(chưa có comment)

---
