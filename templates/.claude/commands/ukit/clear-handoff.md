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

## Step 2 — Merge + commit + push to $BASE

This is the **only step in the entire handoff that commits and pushes to the base branch.**

```bash
git checkout $BASE

# Stage handoff planning docs (written to workspace during create-handoff, never committed yet)
git add docs/AI_HANDOFF/
if ! git diff --staged --quiet; then
  git commit -m "docs(handoff): add cycle planning artifacts"
fi

# Merge integration branch (code changes from implement-handoff worktrees)
if git merge handoff/integration --no-ff -m "feat: complete handoff cycle"; then
  git push origin $BASE
  git branch -D handoff/integration
else
  git merge --abort
  echo "⛔ Merge conflict on handoff/integration → $BASE. Resolve manually, then re-run /ukit:clear-handoff."
  exit 1
fi
```

## Step 3 — Cleanup stray worktrees (safety net)

Task worktrees are deleted immediately during implement — none should remain. Safety net only:

```bash
git worktree list | grep '.worktrees/task-' | awk '{print $1}' | while read wt; do
  name=$(basename $wt)
  git worktree remove $wt --force 2>/dev/null
  git branch -D handoff/$name 2>/dev/null
done

git worktree prune
```

## Step 4 — Archive cycle

Read INDEX.md for cycle ID and task list.
Write `docs/AI_HANDOFF/archive/cycle-NNN.md`:
```
# Cycle NNN — <YYYY-MM-DD>   Base: <BASE>
## Summary: <1 paragraph of what was accomplished>
## Tasks: <copy INDEX.md table>
```
If `archive/` has > 3 files → delete oldest, append 1-line summary to `HISTORY.md`.

## Step 5 — Reset state files

```
PLAN.md  → "# PLAN\n_(empty)_"
INDEX.md → empty table header only
ACTIVE.md → "# ACTIVE\n_(no active cycle)_"
tasks/TASK-*.md → delete all (keep _TEMPLATE.md)
```

## Step 6 — Report

Cycle NNN merged + pushed to $BASE. X tasks completed. Worktrees removed. Ready for new cycle.

> Claude Code: spawn `ukit-small-task-maintainer` (haiku) with steps 1–6.
> Other tools: use lite model, follow steps 1–6 above.

**Next:** `/ukit:create-handoff <new problem description>`
