# TASK-012 — freshness: NUL-safe git porcelain parsing (C79-16)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-016
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`git status --porcelain` output is parsed with plain line-splitting + manual quote-stripping — octal-escaped non-ASCII paths (repo has Vietnamese filenames) and rename arrows misparse → staleness verdict flaps/serves stale. Switch to `-c core.quotePath=false status --porcelain -z` and NUL-record parsing with correct rename field order.

## Target Files

- `src/core/codeintel/freshness.js:174` — invoke `git -c core.quotePath=false status --porcelain -z`.
- `src/core/codeintel/freshness.js:59-72` — rewrite `parsePorcelainPaths` for NUL records: split on `\0`; each record `XY<space>path`; for rename/copy (`R`/`C` in XY) the NEXT NUL field is the ORIG path — first field is already the new path; consume both.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | modified ASCII path | parsed correctly | ` M src/a.js` NUL record |
| 2 | regression | non-ASCII filename (Vietnamese) | literal UTF-8 path parsed (no octal escapes under `-z`/quotePath=false) | `?? tài liệu.md` |
| 3 | regression | rename entry | NEW path tracked; orig field consumed, not emitted | `R  new.js\0old.js\0` record |
| 4 | edge (empty) | clean tree → empty output | `[]`, verdict clean | empty porcelain output |
| 5 | edge (spaces in path) | ` M dir/my file.js` | full path with spaces preserved | spaced filename record |

## Test Files

- `tests/core/freshness.test.js` — cases 1-5 (file exists).
- `tests/core/freshnessIncremental.test.js` — rename + non-ASCII staleness-verdict regression (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/freshness.test.js tests/core/freshnessIncremental.test.js tests/core/memoryFreshness.test.js tests/consistency/memoryFreshnessParity.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Non-ASCII + renamed paths parse correctly (no staleness flapping).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `runGit(rootDir, args)` helper (:27) — unchanged; arg list gains `-c core.quotePath=false` + `-z`.
- Produces: `parsePorcelainPaths` → NUL-record variant (internal); `computeOverlayEntries` semantics unchanged.

---

## Discussion

(chưa có comment)

## Progress

- 2026-09-25T23:09:40+07:00 · milestone: NUL-safe git porcelain parsing (C79-16) · last-green: 43/43 across freshness, freshnessIncremental, memoryFreshness, memoryFreshnessParity · files: src/core/codeintel/freshness.js, tests/core/freshness.test.js, tests/core/freshnessIncremental.test.js · drift: none

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec012-2
SUMMARY: `git status --porcelain` is now invoked as `git -c core.quotePath=false status --porcelain -z` and `parsePorcelainPaths` was rewritten for NUL-separated records (`XY<space>path`); rename/copy records consume the following NUL field (ORIG path) without emitting it. Octal-escaped non-ASCII paths and `->` rename arrows no longer misparse into phantom overlay keys.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (3 in freshness.test.js new describe "porcelain parsing", 2 in freshnessIncremental.test.js new describe "porcelain parsing staleness regression (C79-16)")
FILES_CHANGED:
  - src/core/codeintel/freshness.js: parsePorcelainPaths → NUL-record parser with rename orig-field consumption; runGit status call gains `-c core.quotePath=false` + `-z`
  - tests/core/freshness.test.js: +5 tests (ASCII modified, non-ASCII literal UTF-8, rename new-path-only, clean tree empty, spaces in path)
  - tests/core/freshnessIncremental.test.js: +2 tests (non-ASCII edit flips overlayHash; rename emits only new path)
TESTS_ADDED:
  - tests/core/freshness.test.js: porcelain parsing (NUL-safe, quotePath=false) — 5 tests
  - tests/core/freshnessIncremental.test.js: porcelain parsing staleness regression (C79-16) — 2 tests
VERIFICATION:
  RED (before fix): tests/core/freshness.test.js non-ASCII case failed — `expected [ 't\303\240i li\341\273\207u.md' ] to deeply equal [ 'tài liệu.md' ]`; tests/core/freshnessIncremental.test.js non-ASCII staleness failed — `expected undefined to be defined` (misparsed key → 'deleted:0' → verdict stuck clean). 2 failed / 21 passed.
  command: ../../node_modules/.bin/vitest run tests/core/freshness.test.js tests/core/freshnessIncremental.test.js tests/core/memoryFreshness.test.js tests/consistency/memoryFreshnessParity.test.js
  result: 43 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/core/memoryFreshness.test.js (11 tests) 29ms
    ✓ tests/consistency/memoryFreshnessParity.test.js (9 tests) 315ms
    ✓ tests/core/freshnessIncremental.test.js (12 tests) 1679ms
    ✓ tests/core/freshness.test.js (11 tests) 1291ms
    Test Files  4 passed (4)
         Tests  43 passed (43)
ISSUES: none — milestone commit 15e1377d on handoff/task-012
HANDOFF_TO_REVIEWER: yes — STATUS DONE, all acceptance criteria met; pending_review flip in INDEX.md left to orchestrator per worktree contract
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/freshness.test.js tests/core/freshnessIncremental.test.js tests/core/memoryFreshness.test.js tests/consistency/memoryFreshnessParity.test.js
  result: 43 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 5/5 cases (ASCII modified, non-ASCII literal UTF-8, rename new-path-only + orig consumed, clean tree, spaces in path) plus 2 staleness-verdict regressions; RED_OUTPUT contains real assertion diffs (octal-escaped path mismatch, undefined overlay key)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Parser matches git's -z rename record order (new\0orig) — verified by passing rename test; R/C consume-next-field is correct since v1 emits orig field only for staged R/C. Executor==reviewer model permitted by human-approved single-model override (PLAN.md). No lint/typecheck script exists in package.json — vitest is the full gate.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
