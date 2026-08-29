# TASK-003 — Sticky rule: ending a turn with no output is a defect

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D5

> Inherits `PLAN.md` §7 Global Constraints. Not repeated here.

## Goal

Add one sticky rule to the omp always-apply file so that a model which stops before the work is
finished says so, covering the stalls that never reach a code gate at all.

## Target Files

- `templates/.omp/RULES.md` — add `## 8. Never end a turn silently` immediately after
  `## 7. Safe Patch` (line 54) and before the trailing maintainer note (line 60). No other rule is
  edited, reworded or reordered.

## Context

`.omp/RULES.md` is re-attached near every turn by omp and is the only rule surface guaranteed to
survive compaction. It already carries the Execution Contract ("continue until the actual edit is
made") and the no-"done"-after-read-only rule — but nothing that names the failure the user actually
hit: a turn that ends producing *no output at all*. Rules 2 and 3 both assume the model speaks; this
one makes speaking the requirement.

The file's own header says "Keep this short: every line here is a per-turn tax", so this task ships
a line-count ceiling alongside the rule to stop the file growing by accretion later.

## Required content

Roughly 4-6 lines under the new heading, matching the file's existing terse imperative voice. It
must state:

- Ending a turn with no output is a defect, not a pause.
- If you stop before the work is finished, the last thing you emit is one short line naming what is
  unfinished and what you need.
- "Silence is never a status" — the user cannot distinguish it from a crash.

The strings `never end a turn silently` (case-insensitive) and `unfinished` are asserted by the
tests, so they must appear.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `RULES.md carries the no-silent-stop rule` | `readText(rulesPath)` matches `/never end a turn silently/i` **and** contains `unfinished` | `templates/.omp/RULES.md` |
| 2 | edge — boundary | `RULES.md stays inside its per-turn budget` | `text.split('\n').length` is `< 80` (the file is 62 lines before this change) | same |
| 3 | edge — malformed / numbering | `RULES.md headings stay uniquely and sequentially numbered` | the `## ` headings parse to the numbers `[1,2,3,4,5,6,7,8]` — deep-equal, so a reused or skipped number FAILS | same |
| 4 | regression | `the four original sticky rules survive` | the existing case-2 assertions still hold: contains `Execution Contract`, matches `/never say ["']?done["']?[\s\S]{0,200}read-only/i`, contains `query-index.mjs`, contains `Safe Patch` | same |
| 5 | edge — placement | `the maintainer note stays last` | the index of `Maintainer note, not a per-turn rule` is greater than the index of the new rule heading | same |

## Test Files

- `tests/consistency/ompContextLayer.test.js` — cases 1-5. Case 4 is the file's existing
  `2. RULES.md carries the four sticky rules` test and must be left passing, not rewritten; cases
  1-3 and 5 are new `it(...)` blocks in the same `describe('omp context layer')`. Reuse the file's
  existing `rulesPath` / `readText` helpers.

## Verification Commands

```bash
yarn test tests/consistency/ompContextLayer.test.js
yarn test:release-core
```

No lint or typecheck script exists in this project — see `PLAN.md` §5.

## Acceptance Criteria

- [ ] All 5 cases in §Test Cases PASS.
- [ ] `templates/.omp/RULES.md` is the only non-test file changed.
- [ ] Rules 1-7 are byte-identical to before (`git diff` shows one contiguous insertion and nothing
      else).
- [ ] The new rule is at most 8 lines including its heading and the blank line after it.
- [ ] `yarn test:release-core` green with no new failures.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: (none — documentation surface only)

---

## Discussion

### 2026-08-29 · planner · claude-opus-5

Two notes.

The line-count ceiling in case 2 is not bureaucracy. This file is re-attached near every turn, so
every line is paid for repeatedly; without a test, "one more sticky rule" is a decision nobody ever
has to defend. 80 gives room for roughly two more rules after this one and then forces a real
conversation.

Case 3 exists because inserting a rule is exactly the edit that produces two `## 7.` headings, and
nothing else in the suite would notice. It is cheap and it catches the actual mistake this task
could make.

→ @executor: do not also add this rule to `templates/AGENTS.md` or `templates/CLAUDE.md`. Those are
loaded once per session, not per turn, and they already carry the Execution Contract. Duplicating it
there widens the diff for no behavioural gain and would put this task into a file another cycle may
own.

---
