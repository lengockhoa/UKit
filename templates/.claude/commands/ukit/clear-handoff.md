# /ukit:clear-handoff — Archive + Reset

**Role: CLEANUP**
**Tool: any**
**Model: lite model** (haiku · unic-lite · cheapest available — this is just file ops)

**HARD GATE: Will NOT clear if any task is not `done`.**

---

## Step 1 — Gate check (mandatory, cannot skip)

Read `docs/AI_HANDOFF/INDEX.md`. List every task + status.

If ANY task has status ≠ `done` → **STOP**. Report and exit:

```
⛔ Cannot clear — X task(s) not done:
  TASK-001 [pending_review]    → run /ukit:review-handoff TASK-001
  TASK-003 [changes_requested] → run /ukit:implement-handoff TASK-003
  TASK-005 [ready]             → run /ukit:implement-handoff TASK-005

Fix all tasks first, then re-run /ukit:clear-handoff.
```

Only proceed if ALL tasks are `done`.

## Step 2 — Cleanup worktrees

```bash
git worktree list | grep handoff/
# For each .worktrees/task-xxx:
git worktree remove .worktrees/task-xxx --force
git branch -D handoff/task-xxx
git worktree prune
```

## Step 3 — Archive cycle

Write `docs/AI_HANDOFF/archive/cycle-NNN.md`:
```
# Cycle NNN — <YYYY-MM-DD>
## Summary: <1 paragraph of what was accomplished>
## Tasks: <copy INDEX.md table>
```
If `archive/` has > 3 files → delete oldest, append 1-line to `HISTORY.md`.

## Step 4 — Reset state files

```
PLAN.md       → "# PLAN\n_(empty)_"
INDEX.md      → empty table header only
ACTIVE.md     → "# ACTIVE\n_(no active cycle)_"
tasks/TASK-*.md → delete all (keep _TEMPLATE.md)
```

## Step 5 — Report

Cycle NNN archived. X tasks completed. Worktrees removed. Ready for new cycle.

> Claude Code: spawn `ukit-small-task-maintainer` (haiku) with steps 1–5.
> Other tools: use lite model, follow steps 1–5 above.

**Next:** `/ukit:create-handoff <new problem description>`
