# /ukit:clear-handoff — Archive + Reset

**Role: CLEANUP**
**Tool: any**
**Model: lite model** (haiku · unic-lite · cheapest — this is file ops only)

**HARD GATE: Will NOT clear if any task is not `done`.**

---

## Step 1 — Gate check (mandatory, cannot skip)

Read `docs/AI_HANDOFF/INDEX.md`. List every task + status.
Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`.

If ANY task status ≠ `done` → **STOP**. Report and exit:

```
⛔ Cannot clear — X task(s) not done:
  TASK-001 [pending_review]    → /ukit:review-handoff TASK-001
  TASK-003 [changes_requested] → /ukit:implement-handoff TASK-003
  TASK-005 [ready]             → /ukit:implement-handoff TASK-005
  TASK-006 [merge_conflict]    → rebase handoff/task-006 on handoff/integration, re-run implement

Fix all tasks first, then re-run /ukit:clear-handoff.
```

Only continue if ALL tasks are `done`.

## Step 2 — Cleanup branches (safety net)

Task worktrees are deleted immediately during implement — none should remain.
This step is a safety net + integration branch cleanup:

```bash
# Safety net: remove any stray task worktrees (should already be gone)
git worktree list | grep '.worktrees/task-' | awk '{print $1}' | while read wt; do
  name=$(basename $wt)
  git worktree remove $wt --force 2>/dev/null
  git branch -D handoff/$name 2>/dev/null
done

# Integration branch cleanup (removed by review-handoff on success, but safety net here too)
git branch -D handoff/integration 2>/dev/null

git worktree prune
```

## Step 3 — Archive cycle

Read INDEX.md for cycle ID and task list.
Write `docs/AI_HANDOFF/archive/cycle-NNN.md`:
```
# Cycle NNN — <YYYY-MM-DD>   Base: <BASE>
## Summary: <1 paragraph of what was accomplished>
## Tasks: <copy INDEX.md table>
```
If `archive/` has > 3 files → delete oldest, append 1-line summary to `HISTORY.md`.

## Step 4 — Reset state files

```
PLAN.md  → "# PLAN\n_(empty)_"
INDEX.md → empty table header only
ACTIVE.md → "# ACTIVE\n_(no active cycle)_"
tasks/TASK-*.md → delete all (keep _TEMPLATE.md)
```

## Step 5 — Report

Cycle NNN archived. X tasks completed. Base was $BASE. Worktrees removed. Ready for new cycle.

> Claude Code: spawn `ukit-small-task-maintainer` (haiku) with steps 1–5.
> Other tools: use lite model, follow steps 1–5 above.

**Next:** `/ukit:create-handoff <new problem description>`
