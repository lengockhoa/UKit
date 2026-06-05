# /ukit:clear-handoff

Spawn **ukit-small-task-maintainer** (Haiku / unic-lite) to archive and reset the cycle.

**HARD GATE: Will NOT clear if any task is not `done`.**

---

Spawn Agent:
- `subagent_type: ukit-small-task-maintainer`
- `model: haiku`
- `prompt`:

```
Clear the current handoff cycle.

## Step 1 — GATE CHECK (mandatory, cannot skip)

Read docs/AI_HANDOFF/INDEX.md.
List every task and its status.

Find all tasks where status ≠ done:
  - ready             → not started (run /ukit:implement-handoff TASK-xxx)
  - in_progress       → executor still working
  - pending_review    → waiting for review (run /ukit:review-handoff TASK-xxx)
  - changes_requested → executor must fix (run /ukit:implement-handoff TASK-xxx)
  - critical_block    → executor must fix (run /ukit:implement-handoff TASK-xxx)
  - needs_breakdown   → planner must split (run /ukit:create-handoff to re-plan)
  - blocked           → needs human decision

If ANY task has status ≠ done → STOP IMMEDIATELY. Do NOT proceed to steps 2-4.
Report:

  ⛔ Cannot clear — X task(s) not done:
  - TASK-001 [pending_review] → run /ukit:review-handoff TASK-001
  - TASK-003 [changes_requested] → run /ukit:implement-handoff TASK-003
  
  Fix all tasks first, then re-run /ukit:clear-handoff.

Only continue to Step 2 if ALL tasks are done.

## Step 2 — Cleanup worktrees

git worktree list | grep handoff/
For each .worktrees/task-xxx:
  git worktree remove .worktrees/task-xxx --force
  git branch -D handoff/task-xxx
git worktree prune

## Step 3 — Archive cycle

Read INDEX.md cycle ID.
Write docs/AI_HANDOFF/archive/cycle-NNN.md:
  # Cycle NNN — <YYYY-MM-DD>
  ## Summary: <1 paragraph of what was accomplished>
  ## Tasks: <copy INDEX.md table>

If archive/ has > 3 files → delete oldest, append 1-line summary to HISTORY.md.

## Step 4 — Reset state files

PLAN.md       → "# PLAN\n_(empty)_"
INDEX.md      → empty table header only
ACTIVE.md     → "# ACTIVE\n_(no active cycle)_"
tasks/TASK-*.md → delete all (keep _TEMPLATE.md)

## Step 5 — Report

Cycle NNN archived. X tasks completed. Worktrees removed. Ready for new cycle.
```

After agent completes:
> Ready for new cycle → `/ukit:create-handoff <description>`
