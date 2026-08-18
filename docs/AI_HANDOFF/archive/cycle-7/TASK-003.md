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

## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: claude-opus-5 (unic-smart)
EXECUTOR_MODEL: unic-code (claude-sonnet)
VERIFICATION_RERUN: PASS
  diff x3 (RULES.md, handoff-planner.md, code-reviewer.md mirrors) -> exit 0, byte-identical
  node tests/handoff/cycle7/test-selection-policy.test.mjs -> 8/8 passing, exit 0
  lint/typecheck: correctly N/A (package.json has no lint/typecheck script)
TEST_PLAN_COVERAGE: all-followed (8/8 cases; 5 edge cases of different kinds; RED_OUTPUT messages
  match the real assert strings in the test file and the pre-change diff confirms cases 1-5 were
  necessarily RED; executor honestly reported case 7 as GREEN-on-arrival rather than faking a RED)
FINDINGS:
  critical:
    - none. The load-bearing floor the planner flagged is genuinely unconditional:
      templates/docs/AI_HANDOFF/RULES.md:142 reads "the task MUST fall back to
      `yarn test:release-core`. An empty selection is never permitted." No `may`/`nên` escape hatch.
      Reviewer independence (model-must-differ, own fresh run, failed re-run => CRITICAL) and the
      RED_OUTPUT evidence requirement are textually intact in code-reviewer.md steps 0-1.
  important:
    - templates/.claude/agents/code-reviewer.md:33 (+ .claude/ mirror) — the new sentence tells the
      reviewer to skip the wider suite on non-shared diffs because "the wave-boundary full `yarn test`
      (see docs/AI_HANDOFF/RULES.md "Test selection") is the regression net". That net is not written
      anywhere it points: the new RULES.md "Test selection" section (:136-142) never mentions a wave
      boundary and contains no `yarn test`, and templates/.claude/commands/ukit/handoff-implement.md
      Step 3d (:210) is commit + context checkpoint only, with no full-suite run. Failure mode: a
      reviewer follows the citation, finds no boundary rule, and the narrowed per-task scope has no
      compensating full run — coverage shrinks, which the human's answer #2 forbids. It does not
      self-heal: INDEX.md:38 records that TASK-005 "no longer edits `RULES.md`", so its Step-3d edit
      will put the rule in handoff-implement.md while code-reviewer.md keeps citing RULES.md.
      Correct = add one sentence to the RULES.md "Test selection" section in BOTH mirrors stating
      that a full `yarn test` at the wave/cycle boundary is mandatory and is the regression net for
      the narrowed per-task selection, plus a 9th case asserting that sentence exists in both copies
      (otherwise nothing in the suite detects its removal).
  minor:
    - templates/docs/AI_HANDOFF/RULES.md:138 vs :142 — ":138 says Verification Commands MUST NOT
      default to the full suite; :142 mandates falling back to `yarn test:release-core`, which is the
      full vitest run minus one integration file. Both are correct (default vs fallback) but a planner
      reading only these two lines can read them as contradictory. One clause such as "the floor is a
      fallback, not a default" removes the ambiguity.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Scope discipline was clean — single commit dd1abff touched RULES.md, and
  handoff-implement.md / handoff-fullstack.md / config.json are untouched per the TASK-005 collision
  table. The important finding originates in the task spec (:55-57 dictated the reviewer sentence
  verbatim), not in executor deviation; the executor implemented the spec exactly as written.

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: -
SUMMARY: Fixed the important finding by adding a "Wave/cycle boundary regression net" paragraph to
  the RULES.md "Test selection" section (both mirrors), stating a full `yarn test` run at each
  wave/cycle boundary is mandatory and is the regression net that code-reviewer.md's citation points
  to. Also applied the minor finding as a trivially-safe one-clause addition ("this floor is a
  fallback ... not a default") to remove the MUST-NOT-default vs MUST-fallback ambiguity the reviewer
  flagged. No critical findings were reported, so no critical-finding regression test was needed.
FILES_CHANGED:
  - templates/docs/AI_HANDOFF/RULES.md: added the wave/cycle boundary regression-net paragraph after
    step 3 of "Test selection", plus the "fallback, not a default" clarifying clause on step 3 itself.
  - docs/AI_HANDOFF/RULES.md: dev mirror, refreshed byte-identical from templates/.
  - tests/handoff/cycle7/test-selection-policy.test.mjs: added case 9 — asserts both RULES.md copies
    contain a wave/cycle-boundary sentence that is mandatory (`MUST`), names plain `yarn test` (not
    `yarn test:release-core`), and contains the phrase "regression net". Confirmed RED against the
    pre-fix RULES.md content (via `git stash` of only the two RULES.md files) before applying the fix,
    then GREEN after.
  - `.claude/agents/handoff-planner.md`, `.claude/agents/code-reviewer.md`: refreshed dev mirrors
    (unchanged content this round — copied to stay byte-identical, no edits were needed to these two
    agent files for this round's findings).
TESTS_ADDED:
  - tests/handoff/cycle7/test-selection-policy.test.mjs: case 9 "wave/cycle boundary full-suite
    regression net is documented in both RULES.md copies" (regression test for the important finding).
RED_OUTPUT: |
  (isolated via `git stash -- docs/AI_HANDOFF/RULES.md templates/docs/AI_HANDOFF/RULES.md`, running
  the updated test file with only the RULES.md fix reverted)
  FAIL - wave/cycle boundary full-suite regression net is documented in both RULES.md copies
         docs/AI_HANDOFF/RULES.md: no wave/cycle boundary sentence found
  8/9 passing
  (git stash pop restored the fix; a first attempt using "MANDATORY" instead of "MUST" also failed
  case 9's `/MUST|BẮT BUỘC/` regex — corrected to "MUST happen" before the run below)
VERIFICATION:
  command: |
    mkdir -p .claude/agents docs/AI_HANDOFF
    cp templates/docs/AI_HANDOFF/RULES.md docs/AI_HANDOFF/RULES.md
    cp templates/.claude/agents/handoff-planner.md .claude/agents/handoff-planner.md
    cp templates/.claude/agents/code-reviewer.md .claude/agents/code-reviewer.md
    diff templates/docs/AI_HANDOFF/RULES.md docs/AI_HANDOFF/RULES.md
    diff templates/.claude/agents/handoff-planner.md .claude/agents/handoff-planner.md
    diff templates/.claude/agents/code-reviewer.md .claude/agents/code-reviewer.md
    node tests/handoff/cycle7/test-selection-policy.test.mjs
  result: all three diffs exit 0 (byte-identical); test suite 9/9 passing, exit 0
  output_excerpt: |
    ok   - RULES.md documents all three steps in order
    ok   - planner agent references the resolution order
    ok   - reviewer agent scopes re-run to the task's own commands
    ok   - policy text makes the non-empty floor mandatory
    ok   - fallback is specified as last resort, not first choice
    ok   - reviewer independence clauses survive
    ok   - path-convention step names a real existing test dir
    ok   - dev mirrors are byte-identical
    ok   - wave/cycle boundary full-suite regression net is documented in both RULES.md copies
    9/9 passing
  lint/typecheck: N/A (package.json has no lint/typecheck script — unchanged from round 1).
ISSUES: none. `git status --short` confirms `handoff-implement.md`, `handoff-fullstack.md`, and both
  `config.json` files remain untouched; unrelated sibling-agent changes to
  `templates/.claude/hooks/*`, `docs/AI_HANDOFF/INDEX.md`, `docs/AI_HANDOFF/RUN.md`,
  `docs/AI_HANDOFF/tasks/TASK-001.md`, `docs/AI_HANDOFF/tasks/TASK-002.md`, and
  `tests/handoff/cycle7/worktree-hook-bypass.test.mjs` were present in the tree from other in-flight
  agents and were left alone.
HANDOFF_TO_REVIEWER: yes — changes_requested round requires re-review before `done`.
NEXT: ready for review round 2.
Status: PASS
Note: none

## Reviewer Verdict (round 2)
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (unic-smart)
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS
  diff x3 (RULES.md, handoff-planner.md, code-reviewer.md mirrors) -> exit 0; md5 confirms
  byte-identity independently of `diff`
  node tests/handoff/cycle7/test-selection-policy.test.mjs -> 9/9 passing, exit 0
  lint/typecheck: correctly N/A (package.json has no lint/typecheck script)
ROUND-1 FINDING CLOSED: yes. templates/docs/AI_HANDOFF/RULES.md:144 (+ mirror :144) now carries
  "A full `yarn test` run at each wave/cycle boundary MUST happen and is the regression net for every
  per-task narrowed selection", and explicitly binds code-reviewer.md's citation to that paragraph.
  code-reviewer.md:33's "wave-boundary full `yarn test` ... is the regression net" now resolves to
  real, mandatory text — not loose agreement. Case 9 guards it (asserts MUST + plain `yarn test` via
  /yarn test\b(?!:)/ so `test:release-core` cannot satisfy it + "regression net").
RED EVIDENCE (independently reproduced, not taken on trust): ran the post-fix test file against
  `git show 6f72c09~1` copies of both RULES.md in an isolated tree -> 8/9, case 9 FAIL with the exact
  message the executor pasted. Case 9 is not vacuous: it asserts policy content, not a heading.
QUALITY BAR: not lowered. `git diff 829fa9d..HEAD` shows code-reviewer.md step 1 (RED_OUTPUT must be
  real failing output) and step 0 unchanged; handoff-planner.md's "≥1 happy + ≥2 edge cases of
  different kinds" unchanged; per-task floor (`MUST fall back`, "never permitted") intact at :142;
  boundary run is mandatory, no opt-out clause. Case 6 independence guard still GREEN.
MINOR FIX CHECK: the "fallback ... not a default" clause at :142 is appended after the untouched MUST
  sentence and is purely descriptive — policy meaning unchanged; case 4 still enforces MUST and the
  absence of `may`/`nên` on that line.
SCOPE: handoff-implement.md, handoff-fullstack.md and both config.json are untouched in
  829fa9d..HEAD (TASK-005 collision table respected); `git status` clean after my re-run.
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/handoff/cycle7/test-selection-policy.test.mjs:102 — case 9 uses
      `.split('\n').find(/wave\/cycle boundary|wave-boundary/i)`, i.e. the FIRST matching line in the
      whole file, not the policy paragraph specifically. Today only :144 matches (:53/:71/:80/:88 say
      "wave" but never "wave-boundary"), so it is correct now; a future unrelated line containing
      "wave-boundary" earlier in RULES.md would make the assertions run against the wrong line.
      Failure direction is fail-safe (false RED, never a false GREEN), so non-blocking. Correct =
      anchor the search to the line that also contains "regression net".
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: The operational actor for the boundary run is still absent — handoff-implement.md Step 3d
  (:210-233) and Step 4 (:235-248) run no tests. That is correctly out of scope here (this task is
  forbidden from touching handoff-implement.md) and is TASK-005's E3, which is `ready`, depends on
  TASK-003, and asserts a whole-line `yarn test` before the wave commit in both commands
  (TASK-005.md:67-76, cases 3 and 5). The policy half of the contract is complete; the wiring half is
  not merged yet, so the regression net is not live until TASK-005 lands.
