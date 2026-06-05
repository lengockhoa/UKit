# /ukit:abort-handoff — Force Abandon Cycle (no archive)

**Role: CLEANUP**
**Tool: any**
**Model: lite model** (haiku · unic-lite)

**Use when:** plan is wrong from the root, or cycle is unrecoverable. Discards everything — no archive, no history entry.
**Different from `/ukit:clear-handoff`:** clear = "done, save it". abort = "throw it away".

---

## Step 1 — Confirm intent

Report the current state before doing anything:
```
⚠️  About to ABORT handoff cycle:
  Cycle: <ID>   Goal: <goal>
  Tasks that will be lost: TASK-001 [in_progress], TASK-002 [ready], ...
  Branch to delete: handoff/integration (task worktrees already cleaned up during implement)
  
  This will NOT be archived. All uncommitted work in integration branch will be discarded.
  Respond "confirm abort" to proceed.
```

Wait for human to confirm. If not confirmed → stop.

## Step 2 — Force remove all worktrees + branches

```bash
# Remove task worktrees + branches
git worktree list | grep '.worktrees/task-' | awk '{print $1}' | while read wt; do
  name=$(basename $wt)
  git worktree remove $wt --force
  git branch -D handoff/$name 2>/dev/null
done

# Remove integration branch
git branch -D handoff/integration 2>/dev/null

git worktree prune
```

## Step 3 — Reset state files (no archive)

```
PLAN.md   → "# PLAN\n_(empty)_"
INDEX.md  → empty table header only
ACTIVE.md → "# ACTIVE\n_(no active cycle)_"
tasks/TASK-*.md → delete all (keep _TEMPLATE.md)
```

## Step 4 — Report

Cycle aborted. No archive written. Worktrees and branches removed. Ready for new cycle.

> Claude Code: spawn `ukit-small-task-maintainer` (haiku) with steps 1–4.
> Other tools: use lite model, follow steps above.

**Next:** `/ukit:create-handoff <new problem description>` (start fresh)
