---
name: code-review
description: Evidence-first code review workflow for review, audit, PR feedback, regression checks, and pre-merge quality verification. Use when asked to review changes, audit quality, find risks, or validate external review comments.
---

# Code Review

## Overview

Review is not performance. Do not invent issues. Do not rubber-stamp code.

**Core principle:** every finding must be grounded in codebase evidence.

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
