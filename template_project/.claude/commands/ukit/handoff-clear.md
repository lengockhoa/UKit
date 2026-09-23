# /ukit:handoff-clear — Emergency Reset

**Role: CLEANUP UTILITY**
**Tool: any**
**Model: lite model** (haiku · unic-lite · cheapest — file ops + git cleanup only)

**Use when:** handoff cycle is stuck, abandoned, or you want to wipe and start fresh.
**Not a step in the main process** — main flow is: create → implement → review.

---

## Step 1 — Force-remove all handoff worktrees and branches

```bash
# Remove task worktrees
git worktree list | grep '.worktrees/task-' | awk '{print $1}' | while read wt; do
  name=$(basename "$wt")
  git worktree remove "$wt" --force 2>/dev/null
  git branch -D "handoff/$name" 2>/dev/null
done
git worktree prune

# Remove integration branch if still exists
git branch -D handoff/integration 2>/dev/null || true
```

## Step 2 — Unstage any pending changes

```bash
git restore --staged . 2>/dev/null || true
```

## Step 3 — Archive whatever is done (best-effort)

Read `docs/AI_HANDOFF/INDEX.md` for any tasks that were completed.
Write `docs/AI_HANDOFF/archive/cycle-NNN.md` (if there is anything worth archiving):
```
# Cycle NNN — <YYYY-MM-DD> — ABORTED
## Summary: cycle was cleared before completion
## Spec: <copy SPEC.md — or note its path if archived separately>
## Tasks: <copy INDEX.md table as-is>
```
If `archive/` has > 3 files → delete oldest, append 1-line summary to `HISTORY.md`.

After writing the archive file, **verify the write** — read it back and confirm
the `ABORTED` heading is present; on mismatch or read failure retry once, on
second failure stop and report (same rule as handoff-fullstack's "State-file
write verification").

## Step 4 — Reset state files

```
PLAN.md  → "# PLAN\n_(empty)_"
SPEC.md  → restore the untouched template (keep section headings, clear content)
INDEX.md → empty table header only
ACTIVE.md → "# ACTIVE\n_(no active cycle)_"
RUN.md   → set `Phase: done` (or delete) — a live cursor that is neither `done` nor `blocked`
           makes the Stop gate refuse the next session's stops; clearing a cycle MUST close the cursor.
tasks/TASK-*.md → delete all (keep _TEMPLATE.md)
```

Every file rewritten above is a state file — **verify the write** on each:
read it back and confirm the marker you just wrote (empty INDEX header,
`_(no active cycle)_`, `Phase: done`). On mismatch or read failure retry the
write once; on second failure STOP and report — never leave unverified state
files behind, or the next cycle resumes from stale bytes.

## Step 5 — Report

```
Cleared: X worktrees removed, Y branches deleted, staged changes unstaged.
Handoff docs reset. Ready for new cycle.
```

> Claude Code: spawn `ukit-small-task-maintainer` (haiku). omp: the `task` tool with `agent: "ukit-small-task-maintainer"`.
> Other tools: lite model, follow steps 1–5.

**Next:** `/ukit:handoff-create <new problem description>`
