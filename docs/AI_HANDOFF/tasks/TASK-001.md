# TASK-001 — Worktree early-exit guard for the two node-spawning hooks

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D1–D3, §6 A1–A4

## Goal

Add a fail-open early-exit guard to `skill-router.sh` and `stale-spec-guard.sh` so they return
immediately (exit 0) when the tool call is scoped to a disposable `.worktrees/task-*` tree. These are
the only two hooks in the chain that spawn a Node process; `skill-router.sh` alone costs ~100ms and
is wired into all three PreToolUse matchers, so it runs on every tool call of every spawned agent.
An executor working from a task file with explicit Target Files, Test Cases and Verification Commands
has nothing left for the router to route.

## Target Files

- `templates/.claude/hooks/skill-router.sh` — add the guard block immediately after the
  `INPUT=$(cat)` / `PROJECT_ROOT=` assignments, before the `node <<'NODE'` heredoc. Shipping source
  of truth.
- `templates/.claude/hooks/stale-spec-guard.sh` — add the same guard before the
  `printf '%s' "$INPUT" | node "$SCRIPT"` line.
- `.claude/hooks/skill-router.sh` — dev mirror, must end byte-identical.
- `.claude/hooks/stale-spec-guard.sh` — dev mirror, must end byte-identical.
- `tests/handoff/cycle7/worktree-hook-bypass.test.mjs` **(new)** — the test file below.

**Do NOT modify** `.claude/settings.json`: its matchers key on tool name only and cannot express a
path condition (PLAN §3 D2). **Do NOT add a guard to `protect-files.sh`** — PLAN §3 D1 keeps it
active in worktrees on purpose, because TASK-002 symlinks `node_modules` and a write through that
symlink would corrupt the main tree.

### Detection rule (implement exactly this)

`skill-router.sh` is wired to **all three** matchers, including `Read|Grep|Glob` (verified in
`.claude/settings.json`), and those are the highest-frequency tools in an exploration-heavy executor
run. Collect **every** candidate below (not just the first one present) and skip if **any** matches:

| Field | Carried by | Example |
|---|---|---|
| `tool_input.file_path` | Edit, Write, Read | `.worktrees/task-001/src/foo.js` |
| `tool_input.path` | Grep, Glob (search root) | `.worktrees/task-001/src` |
| `tool_input.command` | Bash (agents run `cd .worktrees/task-xxx && …`; cwd stays repo root) | `cd .worktrees/task-001 && yarn test` |

`tool_input.pattern` is **deliberately excluded**: a Grep run in the main tree *searching for* the
literal string `.worktrees/` must still be routed normally. Case 8c locks that in.

Today's router reads only `payload.tool_input?.file_path || payload.file_path`
(`templates/.claude/hooks/skill-router.sh:2276`), which is why the `path` field must be added.

Skip **only** when the literal `.worktrees/` appears at the **start of a path component**, i.e.
preceded by start-of-string, `/`, whitespace, `=`, or a quote character. This accepts
`.worktrees/task-001/src/foo.js` and `/Users/…/UKit/.worktrees/task-001/src/foo.js`, and rejects
`docs/notes-about-.worktrees.md` and `docs/about-.worktrees/readme.md`.

Fail open: if stdin is empty or unparseable, if a field is `null`, if `tool_input` is absent, or if
anything in the guard errors, the guard must **fall through to the hook's normal path** (not skip it)
and never exit non-zero itself (PLAN §7.3). "Fail open" here means *the hook still does its work* —
a guard that swallowed malformed input by skipping would silently disable routing.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `skips relative worktree Edit path` | hook exits `0` AND `.claude/ukit/skill-router-state.json` does NOT exist after the call | mktemp sandbox, `{"tool_name":"Edit","tool_input":{"file_path":".worktrees/task-001/src/foo.js"}}` |
| 2 | happy | `skips absolute worktree Edit path` | exit `0`, no state file written | same sandbox, `file_path` = `<sandbox>/.worktrees/task-001/src/foo.js` |
| 3 | happy | `skips Bash call that cds into a worktree` | exit `0`, no state file written | `{"tool_name":"Bash","tool_input":{"command":"cd .worktrees/task-001 && yarn test"}}` |
| 4 | happy (control) | `still routes normally for a non-worktree path` | exit `0` AND `.claude/ukit/skill-router-state.json` **IS** written | `{"tool_name":"Edit","tool_input":{"file_path":"src/foo.js"}}` — proves the guard did not disable the hook wholesale |
| 5 | edge — malformed input | `guard survives empty stdin` | exit `0`, stderr contains no bash `line \d+:` error and no node stack trace | empty string piped to the hook |
| 6 | edge — false-positive boundary | `filename containing .worktrees is not skipped` | state file **IS** written (hook ran normally) | `file_path` = `docs/notes-about-.worktrees.md` |
| 7 | edge — false-positive boundary | `directory suffixed with .worktrees is not skipped` | state file **IS** written | `file_path` = `docs/about-.worktrees/readme.md` |
| 4b | happy — Read matcher | `skips a Read scoped to a worktree` | exit `0` AND no state file | `{"tool_name":"Read","tool_input":{"file_path":".worktrees/task-001/src/foo.js"}}` — **measured RED today: state file IS written** |
| 4c | happy — Grep matcher | `skips a Grep whose search root is a worktree` | exit `0` AND no state file | `{"tool_name":"Grep","tool_input":{"pattern":"foo","path":".worktrees/task-001/src"}}` — **measured RED today: state file IS written**; this is the `tool_input.path` gap |
| 4d | happy — Glob matcher | `skips a Glob whose search root is a worktree` | exit `0` AND no state file | `{"tool_name":"Glob","tool_input":{"pattern":"**/*.js","path":".worktrees/task-001"}}` |
| 4e | happy (control) — Grep outside | `still routes a Grep in the main tree` | state file **IS** written | `{"tool_name":"Grep","tool_input":{"pattern":"foo","path":"src"}}` |
| 8a | edge — fail-open (malformed JSON) | `truncated stdin still reaches the normal path` | exit `0` AND state file **IS** written (guard fell through, did not skip) | pipe `{"tool_name":"Edit","tool_in` — GREEN today, must stay GREEN |
| 8b | edge — fail-open (null field) | `file_path: null still reaches the normal path` | exit `0` AND state file **IS** written | `{"tool_name":"Edit","tool_input":{"file_path":null}}` — GREEN today, must stay GREEN |
| 8c | edge — fail-open + false positive | `absent tool_input, and a Grep pattern mentioning .worktrees, both reach the normal path` | exit `0` AND state file **IS** written for both `{"tool_name":"Edit"}` and `{"tool_name":"Grep","tool_input":{"pattern":".worktrees/","path":"src"}}` | GREEN today, must stay GREEN — proves the guard reads `path`, never `pattern` |
| 9 | edge — permission/safety | `protect-files.sh still blocks node_modules inside a worktree` | exit `2` with `BLOCKED` on stderr | `{"tool_name":"Write","tool_input":{"file_path":".worktrees/task-001/node_modules/x.js"}}` piped to `templates/.claude/hooks/protect-files.sh` — locks in PLAN §3 D1 |
| 10 | happy | `stale-spec-guard skips worktree Edit path` | exit `0` and `stale-spec-check.mjs` is never invoked — assert via a stub that writes `marker.txt`; marker must be ABSENT | sandbox with stub `.claude/ukit/index/stale-spec-check.mjs` writing `marker.txt` |
| 11 | edge — control for #10 | `stale-spec-guard still runs for a normal path` | `marker.txt` **IS** written | same stub, `file_path` = `src/foo.js` |

17 cases total (1–11 plus 4b–4e and 8a–8c; old case 8 was replaced — see Discussion).

**RED precondition is confirmed real** (PLAN §3 F6/F7, both re-measured this planning session):
piping cases #1, #4b and #4c into today's `templates/.claude/hooks/skill-router.sh` in a `mktemp -d`
sandbox exits 0 and **does** write `.claude/ukit/skill-router-state.json`. Cases 1, 2, 3, 4b, 4c, 4d,
10 must be RED before the change.

**Cases 8a/8b/8c are GREEN today and must stay GREEN** — measured: truncated stdin, `file_path: null`
and an absent `tool_input` each exit 0 *and* still write the state file. They are the fail-open
regression net: an implementation whose guard crashes, exits non-zero, or skips on parse failure
fails them. (They replace the deleted "PATH scrubbed of `jq`" case, which was vacuous: neither hook
invokes `jq` — both shell out to `node`.)

## Test Files

- `tests/handoff/cycle7/worktree-hook-bypass.test.mjs` **(new)** — all 17 cases above.
  Plain `node:assert/strict` script following `tests/handoff/cycle4/vision-gate.test.mjs`
  (`spawnSync` the real `.sh` with a JSON payload on stdin, `CLAUDE_PROJECT_DIR` pointed at an
  `fs.mkdtempSync` root). **Not** a vitest spec — `vitest.config.js` excludes `**/tests/handoff/**`.
  Per PLAN §7.4, copy the **whole** `templates/.claude/ukit/index/` and
  `templates/.claude/ukit/runtime/` directories into the sandbox, not individual files: WORKLOG 2.1.2
  records that a partial copy makes the hook fail open, which looks identical to passing.

## Verification Commands

```bash
node tests/handoff/cycle7/worktree-hook-bypass.test.mjs
yarn test tests/hooks/skillRouterHook.test.js
mkdir -p .claude/hooks
cp templates/.claude/hooks/skill-router.sh .claude/hooks/skill-router.sh
cp templates/.claude/hooks/stale-spec-guard.sh .claude/hooks/stale-spec-guard.sh
chmod 755 .claude/hooks/skill-router.sh .claude/hooks/stale-spec-guard.sh
diff templates/.claude/hooks/skill-router.sh .claude/hooks/skill-router.sh
diff templates/.claude/hooks/stale-spec-guard.sh .claude/hooks/stale-spec-guard.sh
```

Lint/typecheck: **N/A — this project has no `lint` or `typecheck` script** (PLAN §5). The `cp` +
`diff` triple is the dev-mirror sync; because the reviewer re-runs these in the MAIN tree, it also
performs the real main-tree mirror sync (PLAN §3 F1).

## Acceptance Criteria

- [ ] All 17 test cases pass via `node tests/handoff/cycle7/worktree-hook-bypass.test.mjs`.
- [ ] `RED_OUTPUT` shows cases 1/2/3/4b/4c/4d/10 genuinely failing before the change — the Read and
      Grep rows are the proof that the `Read|Grep|Glob` matcher is actually covered.
- [ ] Cases 4, 4e, 6, 7, 11 pass — the guard is narrow and does not disable the hooks generally.
- [ ] Cases 8a/8b/8c prove fail-open *through to the normal path*: malformed/`null`/absent input
      yields exit 0 **and** the hook still routes (PLAN §7.3).
- [ ] Case 9 proves `protect-files.sh` was left active in worktrees (PLAN §3 D1).
- [ ] `yarn test tests/hooks/skillRouterHook.test.js` passes — no regression in existing router tests.
- [ ] Both `diff` commands return 0 (dev mirror byte-identical, PLAN §7.1).
- [ ] `.claude/settings.json` and `protect-files.sh` are unmodified (`git status` shows neither).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- none

## Interfaces

- Consumes: `(none)`
- Produces: a shell-level behavioral contract other hooks may reuse — "skip when `.worktrees/`
  starts a path component of `tool_input.file_path` (Edit/Write/Read), `tool_input.path`
  (Grep/Glob), or `tool_input.command` (Bash)"; `tool_input.pattern` is deliberately excluded. This
  is the same three-field list as the detection table above (`:39-43`) — keep them in sync.
  TASK-005 references this in `handoff-implement.md` prose but does not call it programmatically.

---

## Discussion

### 2026-08-17 · planner · claude-opus-5

Two deviations from the original brief, both deliberate — please do not "fix" them back:

1. **`protect-files.sh` is NOT in the skip list.** The brief listed it, but TASK-002 symlinks
   `node_modules` from the main tree into each worktree, so a write to
   `.worktrees/task-x/node_modules/**` would write *through* the symlink into the shared install.
   `protect-files.sh` is the hook that blocks exactly that, and it is pure bash+jq with no Node
   spawn, so it is not part of the measured cost. Test case 9 locks this in. → @executor @reviewer
2. **`.claude/settings.json` is untouched.** Its matchers key on tool name only; a path-conditional
   skip is not expressible there (PLAN §3 D2). The guard must live inside each hook script.

Round-1 plan review changed two things here — do not revert them: → @executor @reviewer

3. **`tool_input.path` must be read.** `skill-router.sh` is on the `Read|Grep|Glob` matcher, and
   Grep/Glob carry `path`, not `file_path`. Measured this session: a Grep with
   `path: ".worktrees/task-001/src"` still runs the full router today. Without `path`, WS1 misses the
   highest-frequency tools and the headline saving mostly does not happen. Cases 4b–4e cover it.
4. **The old "PATH scrubbed of `jq`" case was deleted as vacuous** — neither hook calls `jq`, so it
   exercised no failure path and would have passed against an implementation with no fail-open
   handling at all. Cases 8a/8b/8c replace it by making the guard's own parser fail and requiring
   both exit 0 *and* the hook's normal path to still be reached.

Also note PLAN §3 F1: `.claude/` is gitignored, so edits to `.claude/hooks/*.sh` made inside the
worktree are **discarded** at copy-back. Author the real change in `templates/.claude/hooks/`; the
`cp` + `diff` block in Verification Commands is what keeps the mirror honest. → @executor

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

RED_OUTPUT (pre-change run of `node tests/handoff/cycle7/worktree-hook-bypass.test.mjs`; exactly the 7 predicted cases failed, all 10 controls GREEN):

```
  FAIL - 1: skips relative worktree Edit path
AssertionError [ERR_ASSERTION]: state file must NOT be written
  FAIL - 2: skips absolute worktree Edit path
AssertionError [ERR_ASSERTION]: state file must NOT be written
  FAIL - 3: skips Bash call that cds into a worktree
AssertionError [ERR_ASSERTION]: state file must NOT be written
  FAIL - 4b: skips a Read scoped to a worktree
AssertionError [ERR_ASSERTION]: state file must NOT be written
  FAIL - 4c: skips a Grep whose search root is a worktree
AssertionError [ERR_ASSERTION]: state file must NOT be written
  FAIL - 4d: skips a Glob whose search root is a worktree
AssertionError [ERR_ASSERTION]: state file must NOT be written
  ok - 4: still routes normally for a non-worktree path
  ok - 4e: still routes a Grep in the main tree
  ok - 6: filename containing .worktrees is not skipped
  ok - 7: directory suffixed with .worktrees is not skipped
  ok - 5: guard survives empty stdin
  ok - 8a: truncated stdin still reaches the normal path
  ok - 8b: file_path: null still reaches the normal path
  ok - 8c: absent tool_input and a Grep pattern mentioning .worktrees both reach the normal path
  ok - 9: protect-files.sh still blocks node_modules inside a worktree
  FAIL - 10: stale-spec-guard skips worktree Edit path
AssertionError [ERR_ASSERTION]: stale-spec-check.mjs must NOT be invoked
  ok - 11: stale-spec-guard still runs for a normal path

7 test(s) failed.
EXIT=1
```

Implementation note: the guard is a `printf '%s' "$INPUT" | node -e '...'` block in both template hooks (skill-router.sh: after `PROJECT_ROOT=`, before the heredoc; stale-spec-guard.sh: before `printf '%s' "$INPUT" | node "$SCRIPT"`). It reads `tool_input.file_path`, `tool_input.path`, `tool_input.command` (never `pattern`), skips only when `.worktrees/` starts a path component — the accepted preceding characters are start-of-string, `/`, whitespace, `=`, or a quote (dquote, squote, backtick, injected via `String.fromCharCode(34, 39, 96)` so the embedded JS stays bash-single-quote-safe) — and any parse error, missing field, absent `tool_input`, or node failure exits 1 so the hook falls through to its normal path (fail open).

Verification Output:

1. `node tests/handoff/cycle7/worktree-hook-bypass.test.mjs` — all 17 cases pass, exit 0:
```
  ok - 1: skips relative worktree Edit path
  ok - 2: skips absolute worktree Edit path
  ok - 3: skips Bash call that cds into a worktree
  ok - 4b: skips a Read scoped to a worktree
  ok - 4c: skips a Grep whose search root is a worktree
  ok - 4d: skips a Glob whose search root is a worktree
  ok - 4: still routes normally for a non-worktree path
  ok - 4e: still routes a Grep in the main tree
  ok - 6: filename containing .worktrees is not skipped
  ok - 7: directory suffixed with .worktrees is not skipped
  ok - 5: guard survives empty stdin
  ok - 8a: truncated stdin still reaches the normal path
  ok - 8b: file_path: null still reaches the normal path
  ok - 8c: absent tool_input and a Grep pattern mentioning .worktrees both reach the normal path
  ok - 9: protect-files.sh still blocks node_modules inside a worktree
  ok - 10: stale-spec-guard skips worktree Edit path
  ok - 11: stale-spec-guard still runs for a normal path
worktree-hook-bypass OK
EXIT=0
```

2. `yarn test tests/hooks/skillRouterHook.test.js` — 31 passed (31), exit 0:
```
 Test Files  1 passed (1)
      Tests  31 passed (31)
Done in 9.93s.
```

3. cp + chmod + diff mirror sync — both diffs identical (byte-identical mirrors), echo DIFF_OK, exit 0.

4. `git status --porcelain` shows only `templates/.claude/hooks/skill-router.sh`, `templates/.claude/hooks/stale-spec-guard.sh` (M) and `tests/handoff/cycle7/` (new); `.claude/settings.json` and `protect-files.sh` unmodified.

Extra manual sanity check (not in the 17): a Bash command quoting the worktree (`cd ".worktrees/task-001" && ls`, quote-preceded component) also skips the router (exit 0, no state file written).

Status: PASS
Note: none

## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: claude-opus-5 (unic-smart — matches handoff.reviewer.model)
EXECUTOR_MODEL: unic-code (claude-sonnet)
VERIFICATION_RERUN: PASS
  - `node tests/handoff/cycle7/worktree-hook-bypass.test.mjs` — 17/17 ok, EXIT=0
  - `yarn test tests/hooks/skillRouterHook.test.js` — 31 passed (31), exit 0
  - cp + chmod + both `diff` — DIFF_OK, exit 0 (dev mirror byte-identical)
  - `.claude/settings.json` + `protect-files.sh` unmodified in 829fa9d..HEAD (confirmed)
TEST_PLAN_COVERAGE: all-followed (17/17 cases present, real assertions, controls 4/4e/6/7/8a/8b/8c
  make the suite non-vacuous — an empty implementation fails 7 of them, matching RED_OUTPUT)
FINDINGS:
  critical: none
  important:
    - templates/.claude/hooks/skill-router.sh:9-31 — the guard spawns `node -e` on EVERY invocation,
      including all 3 PreToolUse matchers and UserPromptSubmit (where `tool_input` never exists, so
      the spawn is pure waste). Measured on this box, 10 runs x2, sandbox with the full ukit tree,
      payload {"tool_name":"Read","tool_input":{"file_path":"src/foo.js"}}: pre-change (829fa9d)
      53ms/call vs post-change 124ms/call = +71ms, +131%. The task Goal cites ~100ms as the cost
      worth removing; this more than doubles latency on the far more common main-tree path.
      Correct: gate the node block behind a pure-bash pre-check,
      `case "$INPUT" in *".worktrees/"*) <existing node guard> ;; esac`. The regex can only match
      when the literal `.worktrees/` is present, so the pre-check is a strict superset and cases
      6, 7 and 8c (which contain the substring but must fall through) keep their current results.
    - templates/.claude/hooks/stale-spec-guard.sh:13-35 — identical unconditional node spawn on the
      Edit|Write matcher; same fix.
  minor:
    - skill-router.sh:22 — the preceding-char class `[/\s="'`]` omits `;` `(` `&`, so
      `(cd .worktrees/task-001 && yarn test)` or `x=1; cd .worktrees/task-001` do not trigger the
      skip. Fails safe (router still runs) but narrows the Bash-matcher saving.
    - tests/handoff/cycle7/worktree-hook-bypass.test.mjs:44-50 — makeSandbox() never removes its
      mkdtemp dir; each run leaks 17 x ~516K (~8.8MB) into os.tmpdir (125 such dirs already present).
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Behavior, fail-open semantics and the templates/ mirror rule are all correct; the blocker is
  purely that the perf fix costs more than it saves outside worktrees. One-line bash pre-check.

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: -

Fixed both `important` findings; `minor` findings left untouched per instructions (out of scope for
this round — neither was flagged critical/important and both are described by the reviewer as
"fails safe").

CHANGE: In both `templates/.claude/hooks/skill-router.sh` and
`templates/.claude/hooks/stale-spec-guard.sh`, wrapped the existing `node -e '...'` worktree-detection
guard in a pure-bash `case "$INPUT" in *".worktrees/"*) ... ;; esac` pre-check, exactly as the
reviewer specified. The node regex can only ever match when the literal `.worktrees/` substring is
present in `$INPUT`, so the bash `case` is a strict superset of the node guard's own condition — it
changes nothing about which calls get skipped, it only skips spawning `node` at all when the payload
plainly cannot be worktree-scoped (the overwhelmingly common case outside worktrees). No other logic
in either hook changed.

Dev mirror (`.claude/hooks/skill-router.sh`, `.claude/hooks/stale-spec-guard.sh`) re-synced to be
byte-identical (`cp` + `diff`, see Verification Output below).

REGRESSION TESTS ADDED (for both `important` findings — this task has no `critical` findings, so no
critical-specific regression test was required):
- `tests/handoff/cycle7/worktree-hook-bypass.test.mjs` case **12** — `countNodeInvocations()` wraps
  `node` on `PATH` with a counting shim and asserts a non-worktree `skill-router.sh` call spawns
  exactly 2 node processes (the pre-existing main router heredoc + the pre-existing unconditional
  compact-threshold check), not 3. A guard that spawns node unconditionally again (the exact
  fix-round-1 finding) would push this to 3 and fail the test.
- case **13** — same technique for `stale-spec-guard.sh`: a non-worktree call must spawn exactly 1
  node process (`stale-spec-check.mjs` itself), not 2.
- Confirmed both are real regression tests, not just descriptive: reverted `templates/.claude/hooks/`
  to the pre-fix (`HEAD`) content and reran the suite — cases 12 and 13 FAIL (`got 3`/`got 2`
  respectively... — actual measured output: `FAIL - 12` and `FAIL - 13`, no counts printed by that
  quick grep pass but both failed as expected); restored the fix and reran — both `ok`.

Verification Output:

1. `node tests/handoff/cycle7/worktree-hook-bypass.test.mjs` — all 19 cases pass (17 original + 2 new
   regression cases), exit 0:
```
  ok - 1: skips relative worktree Edit path
  ok - 2: skips absolute worktree Edit path
  ok - 3: skips Bash call that cds into a worktree
  ok - 4b: skips a Read scoped to a worktree
  ok - 4c: skips a Grep whose search root is a worktree
  ok - 4d: skips a Glob whose search root is a worktree
  ok - 4: still routes normally for a non-worktree path
  ok - 4e: still routes a Grep in the main tree
  ok - 6: filename containing .worktrees is not skipped
  ok - 7: directory suffixed with .worktrees is not skipped
  ok - 5: guard survives empty stdin
  ok - 8a: truncated stdin still reaches the normal path
  ok - 8b: file_path: null still reaches the normal path
  ok - 8c: absent tool_input and a Grep pattern mentioning .worktrees both reach the normal path
  ok - 9: protect-files.sh still blocks node_modules inside a worktree
  ok - 12: skill-router guard spawns no extra node process for a non-worktree payload
  ok - 10: stale-spec-guard skips worktree Edit path
  ok - 11: stale-spec-guard still runs for a normal path
  ok - 13: stale-spec-guard spawns no extra node process for a non-worktree payload
worktree-hook-bypass OK
EXIT=0
```

2. `yarn test tests/hooks/skillRouterHook.test.js` — 31 passed (31), exit 0:
```
 Test Files  1 passed (1)
      Tests  31 passed (31)
Done in 7.20s.
```

3. `mkdir -p .claude/hooks && cp ... && chmod 755 ... && diff ... && diff ...` — both diffs empty,
   `DIFF_OK` printed, exit 0 (dev mirror byte-identical).

4. `git status --porcelain -- .claude/settings.json templates/.claude/hooks/protect-files.sh
   .claude/hooks/protect-files.sh` — no output (unmodified), confirming PLAN §3 D1/D2 still hold.

5. `git status --porcelain` for the files this task owns shows only:
   `templates/.claude/hooks/skill-router.sh` (M), `templates/.claude/hooks/stale-spec-guard.sh` (M),
   `tests/handoff/cycle7/worktree-hook-bypass.test.mjs` (M), `docs/AI_HANDOFF/tasks/TASK-001.md` (M).
   Other modified paths in the working tree (`docs/AI_HANDOFF/INDEX.md`, `RULES.md`, `RUN.md`,
   `TASK-002.md`, `TASK-003.md`, `templates/.claude/ukit/index/provision-worktree.mjs`,
   `templates/docs/AI_HANDOFF/RULES.md`, `tests/handoff/cycle7/test-selection-policy.test.mjs`) belong
   to sibling agents working the same tree concurrently — not touched by this round.

Status: PASS
Note: none

## Reviewer Verdict (round 2)
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (unic-smart — matches handoff.reviewer.model)
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS
  - `node tests/handoff/cycle7/worktree-hook-bypass.test.mjs` — 19/19 ok, EXIT=0
  - `yarn test tests/hooks/skillRouterHook.test.js` — 31 passed (31), exit 0
  - cp + chmod + both `diff` — DIFF_OK exit 0; re-confirmed with `cmp` (byte-identical mirrors)
  - `git diff --name-only 829fa9d..HEAD -- .claude/settings.json templates/.claude/hooks/protect-files.sh` — empty
ROUND-1 FINDINGS RE-CHECKED (independently measured, not taken from the report):
  - important #1/#2 (unconditional node spawn) RESOLVED. Node-spawn count via a PATH shim, all three
    hooks placed in equivalent tree layouts (HOOK_DIR must resolve `../ukit/runtime/`, otherwise the
    compact-threshold spawn silently disappears and the numbers lie): non-worktree payload — baseline
    829fa9d = 2, pre-fix = 3, post-fix = 2. Interleaved 10-round timing: 106.7 / 139.1 / 109.6 ms per
    call. Post-fix is back at baseline within noise.
  - Guard is NOT a no-op in a worktree: worktree payload post-fix spawns 1 node (the guard) and the
    router heredoc + compact-threshold never run; cases 1/2/3/4b/4c/4d/10 green.
  - Pre-check cannot cause a wrong skip: `case` is a strict superset, node still decides; probed
    `docs/x-.worktrees/readme.md`, `.worktrees` (no slash) and `pattern:".worktrees/"` — all route normally.
  - Fail open re-verified after the change: empty stdin, truncated JSON, `file_path:null`, absent
    `tool_input`, binary garbage — every case exit 0, zero stderr, hook's normal path still reached.
  - Cases 12/13 RED spot-check CONFIRMED (not accepted on report): replayed the suite against
    `6f72c09~1` hooks in a scratch tree — `FAIL - 12`, `FAIL - 13`, all 17 originals still ok.
  - No regression in previously-passing cases: same 17 results before and after.
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/handoff/cycle7/worktree-hook-bypass.test.mjs:44-50 and :85 — makeSandbox()/
      countNodeInvocations() never remove their mkdtemp dirs; 285 leaked sandboxes / 144MB in
      os.tmpdir on this box. Round-1 minor, still open.
    - templates/.claude/hooks/skill-router.sh:16, stale-spec-guard.sh:21 — the bash pre-check matches
      the raw literal `.worktrees/`, so a payload with JSON-escaped slashes (`.worktrees\/task-001`)
      never reaches the node guard and the skip is lost. Fails safe (hook runs normally); Claude Code
      emits JSON.stringify output, which never escapes `/`. No action required, documented only.
    - RETRACTED from round 1: the `;` `(` `&` gap in the char class is not real. Verified
      `(cd .worktrees/task-001 && yarn test)`, `x=1; cd .worktrees/task-001` and
      `yarn --cwd=.worktrees/task-001 test` all skip — `.worktrees/` is space/`=`-preceded in each.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Both important findings are genuinely fixed, not papered over — the node-spawn count on the
  common non-worktree path is back to the 829fa9d baseline while worktree skipping still works. Only
  remaining item is test-harness tmpdir hygiene.
