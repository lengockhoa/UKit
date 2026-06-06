# /ukit:implement-handoff — Phase 3: Execute

**Role: EXECUTOR (orchestrated)**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model: code model** (Sonnet · unic-code · cheap-smart)

## Target (optional)
$ARGUMENTS
_Empty = all `ready` tasks. Or: "TASK-001" for a specific task._

---

## Step 1 — Setup

Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`.
Read `docs/AI_HANDOFF/INDEX.md` → collect `ready` tasks (or specific task from $ARGUMENTS).
If no ready tasks → report and stop.

Create integration branch (once per cycle, skip if already exists):
```bash
git branch handoff/integration $BASE 2>/dev/null || echo "already exists"
```

## Step 2 — Build wave groups

Read each `tasks/TASK-xxx.md` for `Dependencies` field:
- Wave 1: `Dependencies: none` (or all deps already `done`)
- Wave N+1: all deps are in Wave N or earlier
- Chain A→B→C = 3 waves of 1 task each (sequential, no parallel)
- Independent A, B, C = 1 wave of 3 tasks (parallel)

## Step 3 — Execute wave by wave

For each wave:

### 3a — Create worktrees (from `handoff/integration`)
```bash
git worktree add -b handoff/task-xxx .worktrees/task-xxx handoff/integration
# (omit -b if branch already exists)
```

### 3b — Run tasks in parallel (one agent/session per task)

Each executor does independently in its own worktree:

```
Read docs/AI_HANDOFF/tasks/TASK-xxx.md

TDD — mandatory:
  1. Write tests from §Test Cases
     cd .worktrees/task-xxx && <test command>
     Confirm RED (immediately GREEN → test is wrong — flag this)
  2. Implement → run → confirm GREEN
  3. Run §Verification Commands inside the worktree:
     cd .worktrees/task-xxx && <each verification command>
     Paste full output.

Commit in worktree:
  git -C .worktrees/task-xxx add -A
  git -C .worktrees/task-xxx commit -m "feat(TASK-xxx): <intent>"
  COMMIT_SHA=$(git -C .worktrees/task-xxx rev-parse HEAD)

Executor Report (append to task file — do NOT touch INDEX.md):
  ## Executor Report
  EXECUTOR_TOOL: <tool>
  EXECUTOR_MODEL: <exact model ID — mandatory>
  EXECUTOR_SUBAGENT: <name or "-">
  COMMIT_SHA: <sha>
  Verification Output: <paste>
  Status: PASS | FAIL
  Note: <issues or "none">
```

> Claude Code: spawn `feature-implementer` agents in parallel (one per task).
> Other tools: open each task in separate session with code model.

### 3c — Orchestrator: merge + IMMEDIATELY delete worktree

For each task that reported back:

**PASS + EXECUTOR_MODEL present:**
```bash
git checkout handoff/integration
if git merge handoff/task-xxx --no-ff -m "feat(TASK-xxx)" 2>/dev/null; then
  # Delete worktree and branch immediately — no lingering
  git worktree remove .worktrees/task-xxx --force
  git branch -D handoff/task-xxx
  # update INDEX.md: status → pending_review
else
  git merge --abort
  git worktree remove .worktrees/task-xxx --force
  git branch -D handoff/task-xxx
  # update INDEX.md: status → merge_conflict
  # append to §Discussion: conflict with <previously merged tasks>
fi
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
Branch new worktrees from `handoff/integration` (now includes Wave N). Repeat 3a–3c.

## Step 4 — Finalize: squash merge + cleanup

All waves complete. Bring all changes back to `$BASE` as a staged diff — no auto-commit.

```bash
git checkout $BASE

# Stage all integration changes without committing
git merge --squash handoff/integration

# Delete integration branch
git branch -D handoff/integration

# Safety-net: remove any stray task worktrees/branches
git worktree list | grep '.worktrees/task-' | awk '{print $1}' | while read wt; do
  name=$(basename "$wt")
  git worktree remove "$wt" --force 2>/dev/null
  git branch -D "handoff/$name" 2>/dev/null
done
git worktree prune
```

All changes are now **staged on `$BASE`**. No branches or worktrees remain.

## Step 5 — Report

```
Wave summary:
  Wave 1: TASK-001 [pending_review], TASK-002 [blocked]
  Wave 2: TASK-003 [pending_review]
All branches and worktrees removed.
Staged diff on $BASE — ready for review.
```

**Next:** switch to strong model → `/ukit:review-handoff`
