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

- 2026-09-25T18:42:50+0700 · milestone: green · last-green: diagnostics.test.js 12/12 pass (4 new TOCTOU-guard cases incl. ENOENT/EACCES/EIO typed mapping) · files: src/core/agentRuntime/diagnostics.js, tests/core/agentRuntime/diagnostics.test.js · drift: none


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

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Exec004-2
- Status: PASS

RED_OUTPUT (pre-fix, `yarn vitest run tests/core/agentRuntime/diagnostics.test.js`):
```text
FAIL  tests/core/agentRuntime/diagnostics.test.js > loadJournal TOCTOU guard > file deleted between pathExists and read → DiagnosticsError, not raw ENOENT
AssertionError: expected Error: ENOENT { code: 'ENOENT' } to be an instance of DiagnosticsError
FAIL  tests/core/agentRuntime/diagnostics.test.js > loadJournal TOCTOU guard > journal unreadable (EACCES) at pre-read → DiagnosticsError, not raw EACCES
AssertionError: expected Error: EACCES { code: 'EACCES' } to be an instance of DiagnosticsError
FAIL  tests/core/agentRuntime/diagnostics.test.js > loadJournal TOCTOU guard > no bare Error escapes loadJournal on fs failure (typed-error contract)
Tests 3 failed | 8 passed (11)
```

Change: `loadJournal` (:92-115) — the `fs.readFile` pre-read for `truncatedTail` is now wrapped in try/catch. ENOENT → `DiagnosticsError('journal_missing')` (file raced away == absent); any other fs failure → `DiagnosticsError('journal_unreadable', <err.code>)`. Guarded `readJournal` path unchanged.

Verification Output (`yarn vitest run tests/core/agentRuntime/diagnostics.test.js tests/core/diagnostics.test.js tests/audit/diagnosticsRender.test.js`):
```text
Test Files  1 failed | 2 passed (3)
Tests  1 failed | 38 passed (39)
```
- `tests/core/agentRuntime/diagnostics.test.js`: 12/12 PASS (all 4 new TOCTOU-guard cases green; no regression).
- `tests/core/diagnostics.test.js`: PASS.
- `tests/audit/diagnosticsRender.test.js`: 1 failure — orphan-export snapshot lost `classifyHang.js:EVIDENCE_KINDS`. PRE-EXISTING, verified by `git stash` + rerun on unmodified base (still fails 19/20). Root cause: `src/core/memory/records.js:48` now exports `EVIDENCE_KINDS` (sibling commit addc2f15 wave-1), whose name textually matches the audit's orphan-scan regex, so classifyHang's export no longer counts as orphaned. Not caused by TASK-004; belongs to whichever task added that export to records.js.

Note: internal error-contract fix, no user-facing surface → no docs/CHANGELOG change needed.
