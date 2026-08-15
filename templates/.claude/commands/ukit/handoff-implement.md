# /ukit:handoff-implement — Phase 3: Execute

**Role: EXECUTOR (orchestrated)**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model: code model** (Sonnet · unic-code · cheap-smart)

## Target (optional)
$ARGUMENTS
_Empty = all `ready` tasks. Or: "TASK-001" for a specific task._

> **NO git commit. NO git push. Ever.** AI only makes file changes. Human commits when ready.

---

## Step 1 — Setup

Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`.
Read `docs/AI_HANDOFF/INDEX.md` → collect `ready` tasks (or specific task from $ARGUMENTS).
If no ready tasks → report and stop.

Verify working tree is clean before starting:
```bash
git status   # must be clean — no uncommitted changes
```

If working tree is dirty → stop. Ask human to commit or stash first.

## Step 2 — Build wave groups

Read each `tasks/TASK-xxx.md` for `Dependencies` field:
- Wave 1: `Dependencies: none` (or all deps already `done`)
- Wave N+1: all deps are in Wave N or earlier
- Chain A→B→C = 3 waves of 1 task each (sequential, no parallel)
- Independent A, B, C = 1 wave of 3 tasks (parallel)

### Conflict check — mandatory, before spawning any wave

For every pair of tasks landing in the same wave, compare their `Target Files` lists. If
any file path appears in both, STOP — do not spawn that wave. This is the code-level
safety net for the planner's own §2 Scope constraint (same-wave tasks must not share a
file) in case it slipped through review. Mark both conflicting tasks `needs_breakdown` in
`INDEX.md` and report the conflicting file(s) to the human; do not resolve it yourself by
reordering or guessing a dependency.

### Batch each wave — mandatory

Read `handoff.maxParallelAgents` from `.ukit/storage/config.json` (default **10**). A wave
with more tasks than that is split into consecutive batches of at most that many; finish
one batch completely (including 3c copy-back and worktree deletion) before starting the
next.

Never spawn a whole wide wave at once. Every background agent carries its own context
window, and each finished report is injected back into this session — a wave of 20+ is
the fastest way to blow the orchestrator's own context window, which kills the run and
leaves worktrees behind. Dependencies still take priority: batching only ever narrows a
wave, never reorders it across waves.

## Step 3 — Execute wave by wave

For each wave (and for each batch within it):

### 3a — Create worktrees (from `$BASE`, no extra branch)
```bash
git worktree add -b handoff/task-xxx .worktrees/task-xxx $BASE
# (omit -b if branch already exists)
```

### 3b — Run tasks in parallel (one agent/session per task)

**Claude Code — MANDATORY, do this before anything else in this wave:** call the Agent tool once per task **in the current batch** (in parallel, at most `handoff.maxParallelAgents`), each with `subagent_type: "feature-implementer"`. Do NOT implement the tasks yourself in the current session — this step is contracted to the code tier (sonnet/unic-code), which only the spawned agent's frontmatter model guarantees.

Each spawned agent works independently in its own worktree — **NO git commit, NO git add**:

```
Read docs/AI_HANDOFF/tasks/TASK-xxx.md

TDD — mandatory:
  1. Write tests from §Test Cases
     cd .worktrees/task-xxx && <test command>
     Confirm RED — paste the actual failing output, don't just assert it happened
     (immediately GREEN → test is wrong — flag this)
  2. Implement → run → confirm GREEN
  3. Run §Verification Commands inside the worktree:
     cd .worktrees/task-xxx && <each verification command>
     Paste full output.

DO NOT run: git add, git commit, git push — leave files as-is in worktree.

Executor Report (append to task file — do NOT touch INDEX.md):
  ## Executor Report
  EXECUTOR_TOOL: <tool>
  EXECUTOR_MODEL: <exact model ID — mandatory>
  EXECUTOR_SUBAGENT: <name or "-">
  RED_OUTPUT: <paste the actual failing-test output from step 1 — a claim like
               "confirmed" without pasted output is not acceptable>
  Verification Output: <paste>
  Status: PASS | FAIL
  Note: <issues or "none">
```

> Other tools without subagent support: open each task in a separate session with the code model.

### 3c — Orchestrator: copy changes to main + IMMEDIATELY delete worktree

For each task that reported back:

**PASS + EXECUTOR_MODEL present:**
```bash
WORKTREE=".worktrees/task-xxx"

# Copy modified tracked files to main working tree
git -C "$WORKTREE" diff --name-only | while read f; do
  mkdir -p "$(dirname "$f")"
  cp "$WORKTREE/$f" "$f"
done

# Copy new untracked files
git -C "$WORKTREE" ls-files --others --exclude-standard | while read f; do
  mkdir -p "$(dirname "$f")"
  cp "$WORKTREE/$f" "$f"
done

# Delete worktree and branch immediately
git worktree remove "$WORKTREE" --force
git branch -D handoff/task-xxx

# update INDEX.md: status → pending_review
```

**FAIL:**
```bash
git worktree remove .worktrees/task-xxx --force
git branch -D handoff/task-xxx
# update INDEX.md: status → blocked
```

**EXECUTOR_MODEL missing:**
```bash
git worktree remove .worktrees/task-xxx --force
git branch -D handoff/task-xxx
# update INDEX.md: status → needs_executor_report
```

**Orchestrator writes INDEX.md** — agents never touch INDEX directly.
**Worktrees are always deleted immediately** — no exceptions.

### 3d — Next wave
Create new worktrees from `$BASE`. Repeat 3a–3c.

## Step 4 — Finalize: verify cleanup

All waves complete. Verify:

```bash
git worktree list        # must show only main worktree
git branch | grep handoff  # must be empty
git status               # shows uncommitted changes — this is expected
git diff --stat          # summary of everything that changed
```

All changes are in the **main working tree as uncommitted files**. No branches or worktrees remain.

## Step 5 — Report

```
Wave summary:
  Wave 1: TASK-001 [pending_review], TASK-002 [blocked]
  Wave 2: TASK-003 [pending_review]
All worktrees and branches removed.
Uncommitted changes in working tree — human commits when ready.
```

**Next:** switch to strong model → `/ukit:handoff-review`
