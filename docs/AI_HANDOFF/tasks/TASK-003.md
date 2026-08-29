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

## Executor Report

EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
 FAIL  tests/consistency/ompContextLayer.test.js > omp context layer > RULES.md carries the no-silent-stop rule
AssertionError: expected '# .omp/RULES.md — sticky always…' to match /never end a turn silently/i
 ❯ tests/consistency/ompContextLayer.test.js:53:18
     51|   it('RULES.md carries the no-silent-stop rule', () => {
     52|     const text = readText(rulesPath);
     53|     expect(text).toMatch(/never end a turn silently/i);
       |                  ^
     54|     expect(text).toContain('unfinished');
     55|   });

 FAIL  tests/consistency/ompContextLayer.test.js > omp context layer > RULES.md headings stay uniquely and sequentially numbered
AssertionError: expected [ 1, 2, 3, 4, 5, 6, 7 ] to deeply equal [ 1, 2, 3, 4, 5, 6, 7, 8 ]
 ❯ tests/consistency/ompContextLayer.test.js:65:21
     63|     const text = readText(rulesPath);
     64|     const numbers = [...text.matchAll(/^## (\d+)\./gm)].map((m) => Num…
     65|     expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
       |                     ^
     66|   });

 FAIL  tests/consistency/ompContextLayer.test.js > omp context layer > the maintainer note stays last
AssertionError: expected -1 to be greater than -1
 ❯ tests/consistency/ompContextLayer.test.js:72:26
     70|     const newRuleIndex = text.indexOf('## 8.');
     71|     const maintainerNoteIndex = text.indexOf('Maintainer note, not a p…
     72|     expect(newRuleIndex).toBeGreaterThan(-1);
       |                          ^
     73|     expect(maintainerNoteIndex).toBeGreaterThan(newRuleIndex);
       |                                 ^

 Test Files  1 failed (1)
      Tests  5 failed | 11 passed (16)
```
Note: `RULES.md stays inside its per-turn budget` (case 2) was already GREEN before the source
change — the file was 62 lines and 62 < 80 holds regardless of the new rule, so this boundary test
asserts an invariant of the finished state rather than a state that must flip red-to-green. It is
still a real guard: it would have failed had the new rule pushed the file over 80 lines. Flagging
per the RED-confirmation instruction rather than silently proceeding.

Verification Output:

`yarn test tests/consistency/ompContextLayer.test.js` (after implementation):
```
 ✓ tests/consistency/ompContextLayer.test.js (16 tests) 26ms
 Test Files  1 passed (1)
      Tests  16 passed (16)
```

`yarn test:release-core`:
```
 Test Files  71 passed (71)
      Tests  1093 passed (1093)
   Duration  68.05s (transform 979ms, setup 0ms, collect 3.41s, tests 252.20s, environment 7ms, prepare 2.84s)
```

Note on running the suite in this worktree: it is a fresh `git worktree` checkout, so gitignored
local dev/runtime state (`node_modules/`, `.ukit/`, `.claude/settings.json`, `.claude/hooks/*`) that
exists in the main worktree was absent here and caused unrelated ENOENT failures on first run. These
were bridged with symlinks back to the main worktree's copies purely to execute the test suite, then
removed before finishing — `git status --porcelain` at report time shows only the two intended files
changed (`templates/.omp/RULES.md`, `tests/consistency/ompContextLayer.test.js`).

Status: PASS

Note: `git diff templates/.omp/RULES.md` is a single contiguous insertion (new `## 8.` block) between
existing `## 7. Safe Patch` and the maintainer note blockquote; rules 1-7 and the maintainer note are
byte-identical to before. The new rule block is 6 lines including its heading and the trailing blank
line (within the 8-line cap). All 5 §Test Cases pass; the pre-existing case-4/case-2 four-sticky-rules
test was left unmodified and still passes.

---

---

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved

Reviewer notes: `templates/.omp/RULES.md:60-65` is a single contiguous insertion between rule 7 and the maintainer-note blockquote; rules 1-7 are untouched, numbering stays sequential, and the maintainer note stays last. The new guards in `tests/consistency/ompContextLayer.test.js` assert real content (`/never end a turn silently/i`, `'unfinished'`), sequential heading numbers, and note ordering — not a tautology. The executor's disclosure that the line-budget case was green pre-change is accurate and correctly reasoned (it is a ceiling guard, not a red-to-green case).
Re-ran: `yarn test tests/consistency/ompContextLayer.test.js ...` 90/90 pass; `yarn test:release-core` 71 files / 1179 tests pass.
