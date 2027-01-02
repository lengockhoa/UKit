---
name: code-review
description: Evidence-first code review workflow for review, audit, PR feedback, regression checks, and pre-merge quality verification. Use when asked to review changes, audit quality, find risks, or validate external review comments.
---

# Code Review

## Overview

Review is not performance. Do not invent issues. Do not rubber-stamp code.

**Core principle:** every finding must be grounded in codebase evidence.

When the `ukit-codemode` `run` tool is listed, gather batch evidence (many reads, greps, comparisons, test-result aggregates) with one Code Mode program that returns `path:line` pointers; the verdict, scope and acceptance criteria stay yours, and raw evidence stays available to you and to Sol Review (`delegation-routing/references/code-mode.md`).

## Use This Skill For

- review this change
- audit this diff
- check for bugs/regressions
- validate PR quality before merge
- verify external review comments

## Review Order

Check in this order:

1. **Correctness**
   - does the code actually implement the requested behavior?
   - are there obvious broken paths, stale refs, wrong assumptions, or missing cases?

2. **Regression risk**
   - what existing behavior could this break?
   - are touched shared paths/tests/contracts still aligned?

3. **Safety / security / data loss**
   - destructive actions
   - auth/permission checks
   - path handling
   - unsafe shell / DB / file operations

4. **Performance / scale**
   - accidental N+1, repeated I/O, redundant parsing, large scans inside hot paths

5. **Maintainability**
   - duplicated logic
   - dead branches
   - misleading naming
   - drift between docs/tests/source

## Test Diffs (when the change adds or edits tests)

Apply the checklist in `testing-quality` `references/review-checklist.md` (network, global mutation, silent retry, weakened assertions, per-test spawn/install, sleeps, budgets) in addition to the items below.

Run `node .claude/ukit/index/test-batches.mjs audit --changed` first. It statically enforces case budgets and fixture teardown on new test files. Then verify by reading:

- **Fixture builds an app/server/client/DB/browser without teardown** → **P1**. Flag `return app` fixtures, `yield` with nothing after it, missing `afterAll`/`afterEach` close, and uncancelled background tasks. These leak per test and caused multi-GB suites in the field.
- **App per test with unique names / global registries** (`Sanic(f"app_{uuid}")`, OpenAPI/docs singletons, module-level routers keeping app refs) → **P1**, unless teardown unregisters and clears them.
- **Real data reachable** → **P0** if it writes, P1 if it reads. Examples: hardcoded user/project paths, app paths captured at import time, test env set after the app import, background sweeps/fetch left enabled.
- **Oversized new test file** over the category budget (count parametrize expansion) without a recorded exception → **P2**. Suggest a split by behaviour that keeps fixture lifecycles intact.
- **Shared mutable state / order dependence / unclosed files, sessions or subprocesses** → P2 (P1 if it already flakes).
- **Tests skipped, deselected or xfailed to save time or RAM**, or a full-suite claim backed only by the last batch → **P1**.
- **Sustainability**: a cheaper test type would prove the same behaviour (unit over app-heavy, app-heavy over e2e), expensive setup repeated per test where module scope is safe, or workers/parallelism added to hide memory or time cost → P2.
- **Legacy test files**: report violations for refactoring. Never ask to delete, exclude or bulk-rewrite their tests.

Details and remediation patterns: `.claude/skills/testing-quality/memory-safe-tests.md`.

## Workflow

### 1. Gather minimal context

- Read the diff or changed files first
- For non-trivial reviews, use index-first context:
  - open primary target(s)
  - open 1-2 analog/shared files when needed
  - open related tests if behavior is covered

### 2. Verify each concern against reality

Before raising a finding:
- point to the exact file and lines
- explain the concrete failure mode
- verify it is not already handled elsewhere

If a comment from another reviewer looks questionable:
- check the actual codebase behavior first
- do not accept it blindly

## What Makes a Good Finding

A good finding includes:
- **where** the issue is
- **why** it matters
- **when/how** it fails
- **what severity** it deserves

Good:
- “This cache reuse key ignores file moves, so renames keep stale entries until manual cleanup.”

Bad:
- “This could maybe be cleaner.”

## Severity Guide

- **P0** — data loss, security break, destructive wrong behavior
- **P1** — likely bug / broken common path / high regression risk
- **P2** — meaningful but narrower correctness/maintainability issue
- **P3** — minor cleanup or polish

## Review Rules

- Prefer **few precise findings** over many weak ones
- If no real issue is found, say so
- Do not demand refactors without concrete payoff
- Do not call style preference a bug
- If source contradicts docs, source wins — note doc drift separately if relevant
