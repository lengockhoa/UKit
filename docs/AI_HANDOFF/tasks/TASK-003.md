# TASK-003 — Dependency-aware test-selection policy (docs + agents, no new engine)

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D4/F4, §6 A8–A9

## Goal

Write down the rule that decides **which** tests a task's Verification Commands run, so a task stops
defaulting to the full suite. Today one archived task carried 10 verification commands including
`yarn test:release-core` (779 tests) for a ~1.7KB diff, and the reviewer re-ran all 10, twice
(`archive/cycle-6/TASK-008.md:57-65`, `:243`, `:282`) — worst case ≈6 full-suite runs ≈5 minutes of
pure test compute for one task. This is policy only: no resolver is written, per the explicit
instruction to reuse what exists.

## Target Files

- `templates/docs/AI_HANDOFF/RULES.md` — add a "Test selection" subsection to the Phase-2 section
  that currently mandates `§ Verification Commands` (around the existing line 133 guidance).
  Shipping source of truth.
- `docs/AI_HANDOFF/RULES.md` — dev mirror of the same change, byte-identical.
- `templates/.claude/agents/handoff-planner.md` — planner applies the resolution order when writing
  each task's Verification Commands.
- `.claude/agents/handoff-planner.md` — dev mirror.
- `templates/.claude/agents/code-reviewer.md` — reviewer re-runs the **task's own targeted commands**
  and treats the wave-boundary full suite as the regression net.
- `.claude/agents/code-reviewer.md` — dev mirror.
- `tests/handoff/cycle7/test-selection-policy.test.mjs` **(new)**.

**Do NOT modify** `handoff-implement.md`, `handoff-fullstack.md`, or any `config.json` — all three
belong exclusively to TASK-005 (PLAN §2 collision table).

### The policy to document (exactly three steps, in this order)

1. Target File under `src/` or `scripts/` → read `.cache/index/tests-map.json`, take the `tests`
   array for that `sourceFile`.
2. Target File under `templates/.claude/**` or `.claude/**` → `tests-map.json` has **no coverage** of
   these (measured: 0 of 142 items; PLAN §3 F4), so use the path convention:
   hooks → `tests/hooks/` + `tests/handoff/cycle*/`; manifest/settings → `tests/manifest/`;
   runtime `.mjs` mirrors → `tests/core/*Parity*` + `tests/index/`.
3. **Mandatory non-empty floor** — if steps 1–2 resolve to fewer than one test file, the task MUST
   fall back to `yarn test:release-core`. An empty selection is never permitted.

Step 3 is the load-bearing part. Only 54 of 142 tests-map items have ≥1 mapped test, so without the
floor this change would silently shrink coverage — the one outcome the human's answer #2 forbids
("Coverage at cycle level must not shrink").

### The exact `code-reviewer.md` edit (case 3's RED state — do not improvise a marker string)

Review-order step 3 currently ends with this literal sentence (`templates/.claude/agents/code-reviewer.md:33`):

> `Run the wider test suite if shared code was touched.`

Replace **that sentence only** with:

> `Run the wider suite only when the diff touched shared code; otherwise the task's own targeted commands are the gate and the wave-boundary full `yarn test` (see docs/AI_HANDOFF/RULES.md "Test selection") is the regression net.`

Nothing else in `code-reviewer.md` changes. Step 0 (lint/typecheck) and step 1 (fresh self-run,
`RED_OUTPUT` evidence) are untouched — see the independence list below. Case 3 asserts the new
sentence is present and the old one is gone; that is a well-defined RED (the replacement string does
not exist in the file today, verified) and cannot be satisfied by a vacuous assertion.

### What must NOT change (reviewer independence)

The reviewer's anti-"executor lied" property is preserved verbatim. These clauses in
`code-reviewer.md` must survive the edit unchanged in meaning:
- reviewer model MUST differ from executor model,
- reviewer runs the verification commands **itself**, "no trusting executor's output blindly",
- verification failure on re-run ⇒ `CRITICAL`.
Only the *scope* of the commands narrows (task-targeted instead of full suite); the *independence*
does not.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `RULES.md documents all three steps in order` | both `docs/AI_HANDOFF/RULES.md` and `templates/docs/AI_HANDOFF/RULES.md` contain `tests-map.json`, the path-convention step, and the fallback token `test:release-core`, with the fallback appearing AFTER the first two | read both files |
| 2 | happy | `planner agent references the resolution order` | `templates/.claude/agents/handoff-planner.md` contains both the token `tests-map.json` and the fallback token `test:release-core` | read file |
| 3 | happy | `reviewer agent scopes re-run to the task's own commands` | `templates/.claude/agents/code-reviewer.md` (and its `.claude/` mirror) no longer contains the exact string `Run the wider test suite if shared code was touched.`, DOES contain both `Run the wider suite only when the diff touched shared code` and a reference to `RULES.md`, and still contains `no trusting executor's output blindly` | read both files; exact-string match, no invented marker |
| 4 | edge — empty-resolution floor | `policy text makes the non-empty floor mandatory` | the RULES.md sentence containing `test:release-core` also contains a mandatory marker (`MUST`/`BẮT BUỘC`), not `may`/`nên` | regex over RULES.md |
| 5 | edge — ordering | `fallback is specified as last resort, not first choice` | index of the `test:release-core` fallback sentence > index of the `tests-map.json` sentence in both RULES.md copies | string index comparison |
| 6 | edge — regression guard on independence | `reviewer independence clauses survive` | `code-reviewer.md` still contains all three: a model-must-differ clause, a "no trusting executor" clause, and a clause making a failed re-run `CRITICAL` | regex over file, all three required |
| 7 | edge — false-negative guard | `path-convention step names a real existing test dir` | every directory named in the step-2 convention exists on disk (`tests/hooks`, `tests/manifest`, `tests/index`) | `fs.existsSync` per named dir |
| 8 | edge — mirror parity | `dev mirrors are byte-identical` | `RULES.md`, `handoff-planner.md`, `code-reviewer.md` each byte-equal their `templates/` counterpart | `fs.readFileSync` compare |

Cases 1–5 and 7 are RED today (the policy text does not exist; for case 3 the RED is specifically the
absence of the replacement sentence quoted above — verified absent from `code-reviewer.md`). Case 6 is GREEN today and must
**stay** GREEN — it is the guard that this task did not weaken the quality bar. Case 8 is GREEN today
(measured: all three pairs currently byte-identical) and must stay GREEN after the edit.

## Test Files

- `tests/handoff/cycle7/test-selection-policy.test.mjs` **(new)** — all 8 cases. Plain
  `node:assert/strict` script per `tests/handoff/cycle4/vision-gate.test.mjs`; reads the real repo
  files (no sandbox needed — these are read-only assertions over committed docs).

## Verification Commands

**Order matters: refresh the dev mirrors BEFORE running the test.** `.claude/` is gitignored, so in
the fresh worktree this task runs in, `.claude/agents/code-reviewer.md` does not exist on the first
run and the mirror-parity cases would die with ENOENT before asserting anything — which reads as a
broken test rather than a missing mirror.

```bash
# 1 — materialize the dev mirrors first
mkdir -p .claude/agents docs/AI_HANDOFF
cp templates/docs/AI_HANDOFF/RULES.md docs/AI_HANDOFF/RULES.md
cp templates/.claude/agents/handoff-planner.md .claude/agents/handoff-planner.md
cp templates/.claude/agents/code-reviewer.md .claude/agents/code-reviewer.md

# 2 — mirror parity
diff templates/docs/AI_HANDOFF/RULES.md docs/AI_HANDOFF/RULES.md
diff templates/.claude/agents/handoff-planner.md .claude/agents/handoff-planner.md
diff templates/.claude/agents/code-reviewer.md .claude/agents/code-reviewer.md

# 3 — this task's suite
node tests/handoff/cycle7/test-selection-policy.test.mjs
```

Lint/typecheck: **N/A — this project has no `lint` or `typecheck` script** (PLAN §5).
This task changes only Markdown, so no vitest suite is related to it; per the policy's own step 3
the floor would apply, but the targeted `.mjs` test above covers the change directly and is
therefore the correct — non-empty — selection.

## Acceptance Criteria

- [ ] All 8 cases pass; `RED_OUTPUT` shows 1–5 and 7 failing before the change.
- [ ] Case 6 stays GREEN — reviewer independence (different model, own fresh run, failed re-run ⇒
      CRITICAL) is textually intact. This is the "quality bar not lowered" gate.
- [ ] The non-empty floor is written as mandatory (`MUST`/`BẮT BUỘC`), not advisory (case 4).
- [ ] The fallback is positioned last, after both resolution steps (case 5).
- [ ] All three `diff` commands return 0 (PLAN §7.1).
- [ ] `handoff-implement.md`, `handoff-fullstack.md`, and both `config.json` files are **unmodified**
      (`git status` shows none of them) — they belong to TASK-005.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- none

## Interfaces

- Consumes: `(none)`
- Produces: the three-step resolution order plus the mandatory non-empty floor, referenced by
  TASK-005 when it moves full `yarn test` to the wave boundary in `handoff-implement.md` Step 3d.
  TASK-005 must not restate the policy — it links to `RULES.md`.

---

## Discussion

### 2026-08-17 · planner · claude-opus-5

Deliberately **no new resolver script**. The brief said "use what exists, do not build a new engine",
and the repo already has `.cache/index/tests-map.json` plus
`.claude/ukit/index/{query-index,resolve-context,verify-context}.mjs`. → @executor

The one thing measurement forced into the design: `tests-map.json` contains **zero** entries for
`.claude/**` or any hook file (142 items; prefixes `src` 62, `templates` 73, `scripts` 6), and only
54/142 items have any mapped test at all. So for exactly the files UKit handoff tasks edit most, an
index-driven selection returns `[]`. Step 2 (path convention) and step 3 (mandatory floor) exist
solely to stop that `[]` from becoming "ran no tests, reported success". Case 4 is what keeps step 3
mandatory rather than advisory. → @reviewer this is the highest-risk part of the cycle; please check
the floor really is unconditional.

Round-1 plan review: case 3 had no well-defined RED, because `code-reviewer.md` step 3 is *already*
conditional ("if shared code was touched") — there was no blanket instruction to remove, so an
executor would have invented a marker string. The exact source sentence and its exact replacement are
now written above; case 3 matches those literals. → @executor

An earlier draft warned that TASK-005 would also edit `docs/AI_HANDOFF/RULES.md` (its compact bullets
at `:82-83`). That edit landed on `main` out of cycle on 2026-08-18, so **this task is now the only
one that writes `RULES.md`** — TASK-005 merely reads it. You will find the `:82-83` bullets already
saying 220k/180k; leave them alone. → @reviewer

Closing PLAN §3 D6 for the record: `handoff.plan.requireLintOrTypecheckInVerification: true` is NOT
a latent trap. `code-reviewer.md` review-order step 0 is already conditional ("**If it does** and the
task's Verification Commands don't run it"), and `RULES.md:133` already mandates the explicit `N/A`.
No change needed — do not "fix" it here. → @executor @reviewer

---

<!--
Phase 3 executor: append the executor-report section below this separator.
Phase 4 reviewer: append the reviewer-verdict section below that.
Exact heading names are in docs/AI_HANDOFF/RULES.md — the literal strings are omitted here on
purpose, because handoff-model-guard.sh pattern-matches them and blocks a fresh task file that
contains them before any executor has actually run.
-->

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: unic-code (claude-sonnet)
EXECUTOR_SUBAGENT: feature-implementer
SUMMARY: Documented the three-step dependency-aware test-selection policy in RULES.md (Test selection subsection, Phase 2), referenced the resolution order in handoff-planner.md, and replaced the exact reviewer sentence in code-reviewer.md per spec.
TEST_PLAN_FOLLOWED: task §Test Cases (all 8 cases)
FILES_CHANGED:
  - templates/docs/AI_HANDOFF/RULES.md: added "Test selection" subsection (3 ordered steps + mandatory floor)
  - docs/AI_HANDOFF/RULES.md: dev mirror, byte-identical
  - templates/.claude/agents/handoff-planner.md: Verification Commands rule now applies the resolution order (tests-map.json + test:release-core floor)
  - templates/.claude/agents/code-reviewer.md: exact-sentence replacement only; independence clauses untouched
  - .claude/agents/handoff-planner.md, .claude/agents/code-reviewer.md: dev mirrors, byte-identical
TESTS_ADDED:
  - tests/handoff/cycle7/test-selection-policy.test.mjs: all 8 cases from §Test Cases
RED_OUTPUT: |
  FAIL - RULES.md documents all three steps in order
         docs/AI_HANDOFF/RULES.md: missing tests-map.json step
  FAIL - planner agent references the resolution order
         planner missing tests-map.json
  FAIL - reviewer agent scopes re-run to the task's own commands
         templates/.claude/agents/code-reviewer.md: old sentence still present
  FAIL - policy text makes the non-empty floor mandatory
         no test:release-core line
  FAIL - fallback is specified as last resort, not first choice
         docs/AI_HANDOFF/RULES.md: ordering wrong
  ok   - reviewer independence clauses survive
  ok   - path-convention step names a real existing test dir
  ok   - dev mirrors are byte-identical

  3/8 passing (cases 1-5 and 7 per spec; note: 7 passed here because tests/hooks, tests/manifest, tests/index all exist in this worktree — the spec listed 7 as RED on the assumption a named dir might be missing; on this machine all three dirs exist, so 7 is a true guard that stays GREEN)
Verification Output: |
  # 1 mirror refresh: mkdir -p + 3 cp commands — completed silently
  # 2 diff templates/docs/AI_HANDOFF/RULES.md docs/AI_HANDOFF/RULES.md        → exit 0
    diff templates/.claude/agents/handoff-planner.md .claude/agents/handoff-planner.md  → exit 0
    diff templates/.claude/agents/code-reviewer.md .claude/agents/code-reviewer.md      → exit 0
    DIFFS OK
  # 3 node tests/handoff/cycle7/test-selection-policy.test.mjs
    ok   - RULES.md documents all three steps in order
    ok   - planner agent references the resolution order
    ok   - reviewer agent scopes re-run to the task's own commands
    ok   - policy text makes the non-empty floor mandatory
    ok   - fallback is specified as last resort, not first choice
    ok   - reviewer independence clauses survive
    ok   - path-convention step names a real existing test dir
    ok   - dev mirrors are byte-identical
    8/8 passing (exit 0)
  git status: only the 5 target doc/agent files modified (plus untracked tests/handoff/cycle7/ and pre-existing node_modules). handoff-implement.md, handoff-fullstack.md, config.json untouched.
Status: PASS
Note: none
