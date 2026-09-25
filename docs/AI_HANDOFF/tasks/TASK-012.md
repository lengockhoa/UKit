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
