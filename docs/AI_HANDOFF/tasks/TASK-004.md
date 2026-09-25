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

---

## Executor Report (fix round 1)

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Fix004
- Status: PASS

Reviewer finding addressed: `loadJournal` (:113-117) re-threw non-`EventStoreError` failures unchanged, so a raw fs error from `readJournal`'s inner `fs.readFile` (eventStore.js:131 — `parseJournalFile` re-checks `pathExists` then reads, a second TOCTOU window) escaped the `DiagnosticsError` contract.

Change: `diagnostics.js` catch (:110-123) now maps coded fs errors — `ENOENT` → `DiagnosticsError('journal_missing')` (file raced away == absent, same contract as the pre-read guard), any other coded fs error → `DiagnosticsError('journal_unreadable', <err.code>)`. Errors without a `.code` still re-throw so real bugs are not masked. `EventStoreError` → `malformed_event` mapping unchanged.

RED_OUTPUT (pre-fix, `../../node_modules/.bin/vitest run tests/core/agentRuntime/diagnostics.test.js`):
```text
FAIL > file deleted after guarded pre-read, before readJournal's inner readFile → DiagnosticsError, not raw ENOENT
AssertionError: expected Error: ENOENT { code: 'ENOENT' } to be an instance of DiagnosticsError
FAIL > fs failure inside readJournal's inner readFile → DiagnosticsError, not raw code
AssertionError: expected Error: EIO { code: 'EIO' } to be an instance of DiagnosticsError
Tests 2 failed | 11 passed (13)
```

Verification Output (`../../node_modules/.bin/vitest run tests/core/agentRuntime/diagnostics.test.js tests/core/diagnostics.test.js tests/audit/diagnosticsRender.test.js`):
```text
Test Files  3 passed (3)
Tests  41 passed (41)
```
- `tests/core/agentRuntime/diagnostics.test.js`: 14/14 PASS — incl. 2 new regression cases driving the fault at readJournal's inner readFile (first call real content, second `ENOENT`/`EIO`), both now typed `DiagnosticsError`.
- `tests/core/diagnostics.test.js`: PASS.
- `tests/audit/diagnosticsRender.test.js`: 20/20 PASS — the previously-reported orphan-export snapshot failure no longer reproduces on this branch.

Note: internal error-contract fix, no user-facing surface → no docs/CHANGELOG change needed.

### Progress (fix round 1)

- 2026-09-25T19:21:00+0700 · milestone: green · last-green: diagnostics.test.js 14/14 + diagnostics.test.js 8/8 + diagnosticsRender.test.js 20/20 (41/41) · files: src/core/agentRuntime/diagnostics.js, tests/core/agentRuntime/diagnostics.test.js · drift: none

---

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (actual runtime; single-model host — same-model separation covered by PLAN.md §Model-Tier Guard Override, human-approved, plus independent verification rerun)
EXECUTOR_MODEL: devin/swe-2 (self-reported)
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/agentRuntime/diagnostics.test.js tests/core/diagnostics.test.js tests/audit/diagnosticsRender.test.js
  result: 41 pass / 0 fail (fresh run on main HEAD 95f1554: diagnostics.test.js 14/14 incl. 2 fix-round cases, diagnosticsRender.test.js 20/20 — prior pre-existing snapshot failure no longer reproduces)
TEST_PLAN_COVERAGE: all-followed — §4 cases 1-4 implemented (happy/TOCTOU/EACCES/contract) + 2 fix-round edge cases driving faults at readJournal's inner readFile; real RED_OUTPUT with AssertionError lines. No lint/typecheck script in package.json — vitest is the only verification surface.
FINDINGS:
  critical:
    - none — prior finding FIXED in code: diagnostics.js:114-121 now maps non-EventStoreError coded fs errors escaping readJournal (second TOCTOU window at eventStore.js:131 parseJournalFile: pathExists re-check then readFile): ENOENT → DiagnosticsError('journal_missing'), other coded → 'journal_unreadable'; code-less errors still re-throw; EventStoreError → malformed_event mapping intact.
  important:
    - none
  minor:
    - file: src/core/agentRuntime/diagnostics.js:103 — pre-read catch maps code-less errors to 'journal_unreadable'/'read_failed' while the readJournal catch (:120) re-throws them; harmonize on re-throw so non-fs bugs are not masked (cosmetic — real fs failures always carry .code).
    - file: docs/AI_HANDOFF/tasks/TASK-004.md — round-1 verdict (changes_requested) was never appended to this file; INDEX carried the status but no verdict block existed on disk.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Fix verified in code, not just claimed: mock-fault tests prove ENOENT/EIO at readJournal's inner readFile now surface as DiagnosticsError; 'journal_missing' for a raced-away file matches the pre-read guard's contract.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
