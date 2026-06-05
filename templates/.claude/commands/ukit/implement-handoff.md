# /ukit:implement-handoff — Phase 3: Execute

**Role: EXECUTOR (orchestrated)**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model: code model** (Sonnet · unic-code · cheap-smart)

## Target (optional)
$ARGUMENTS
_Empty = all `ready` tasks. Or: "TASK-001" for a specific task._

---

## Step 1 — Setup

Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>` (the branch set at plan time).
Read `docs/AI_HANDOFF/INDEX.md` → collect `ready` tasks (or specific task from $ARGUMENTS).
If no ready tasks → report and stop.

Create integration branch (once per cycle, skip if already exists):
```bash
git branch handoff/integration $BASE 2>/dev/null || echo "integration branch already exists"
```

## Step 2 — Build wave groups

Wave structure is inferred from task `Dependencies` fields — read each `tasks/TASK-xxx.md`:
- Wave 1: tasks where `Dependencies: none` (or all deps already `done`)
- Wave 2: tasks whose deps are all in Wave 1
- Wave N+1: tasks whose deps are all in Wave N or earlier

## Step 3 — Execute wave by wave

For each wave:

### 3a — Create worktrees (branch from `handoff/integration`)
```bash
# For each task in this wave:
git worktree add -b handoff/task-xxx .worktrees/task-xxx handoff/integration
# (omit -b if branch already exists; worktrees stay open until review-handoff cleans up)
```

### 3b — Run tasks in parallel (one agent/session per task)

Each executor does — **independently, in its own worktree**:

```
Read docs/AI_HANDOFF/tasks/TASK-xxx.md

TDD — mandatory:
  1. Write tests from §Test Cases
     Run: cd .worktrees/task-xxx && <test command>
     Confirm RED (if immediately GREEN → test is wrong or feature already exists — flag this)
  2. Implement → run → confirm GREEN
  3. Run §Verification Commands from INSIDE the worktree:
     cd .worktrees/task-xxx && <each verification command>
     Paste full output.

Commit in worktree (required before reporting):
  git -C .worktrees/task-xxx add -A
  git -C .worktrees/task-xxx commit -m "feat(TASK-xxx): <intent from task §1>"

Executor Report (append to task file — do NOT touch INDEX.md):
  ## Executor Report
  EXECUTOR_TOOL: <tool name>
  EXECUTOR_MODEL: <exact model ID — mandatory, reviewer will refuse if missing>
  EXECUTOR_SUBAGENT: <subagent name or "-">
  Verification Output: <paste>
  Status: PASS | FAIL
  Note: <any issues, or "none">
```

> Claude Code: spawn `feature-implementer` agents in parallel (one per task).
> Other tools: open each task in a separate session with code model.

### 3c — After all tasks in wave report back (orchestrator)

For each task:
- If `Status: PASS` AND `EXECUTOR_MODEL` present → merge into integration:
  ```bash
  if git merge handoff/task-xxx --no-ff -m "wave-merge(TASK-xxx)" --no-commit 2>/dev/null; then
    git commit -m "wave-merge(TASK-xxx)"
    # update INDEX.md: status → pending_review
  else
    git merge --abort
    # update INDEX.md: status → merge_conflict
    # append to task §Discussion: "merge_conflict with <previously merged tasks in this wave>"
    # report to human: rebase handoff/task-xxx on handoff/integration, re-run
  fi
  ```
- If `Status: FAIL` → update INDEX.md: status → `blocked`
- If `EXECUTOR_MODEL` missing → update INDEX.md: status → `needs_executor_report`; do not set pending_review

**Orchestrator writes INDEX.md** — agents never touch INDEX directly.

### 3d — Next wave
Branch new wave worktrees from `handoff/integration` (which now includes Wave N's code).
Repeat 3a–3c.

## Step 4 — Report

```
Wave summary:
  Wave 1: TASK-001 [pending_review], TASK-002 [blocked]
  Wave 2: TASK-003 [pending_review]
  Merge conflicts: none | TASK-xxx (needs rebase)
  Worktrees open: .worktrees/task-001, .worktrees/task-003
```

**Next:** switch to strong model → `/ukit:review-handoff`
