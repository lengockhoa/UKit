# /ukit:handoff-clear — Emergency Reset

**Role: CLEANUP UTILITY**
**Tool: any**
**Model: lite model** (haiku · unic-lite · cheapest — file ops + git cleanup only)

**Use when:** handoff cycle is stuck, abandoned, or you want to wipe and start fresh.
**Not a step in the main process** — main flow is: create → implement → review.

---

## Step 1 — Receipt-gated cleanup of handoff worktrees and branches

**Clearing is not licence to destroy recovery evidence.** Never force-remove a worktree and
never force-delete a branch — a stuck or abandoned task's unreported work is exactly what
someone may need to recover. Use the shared, receipt-gated helper: it removes
**only** the one task named by a verified landing receipt whose result was independently
Approved and whose source still matches the receipt snapshot and is Git-clean; everything
else is retained with a named reason.

Every remaining `.worktrees/*` entry and `handoff/*` branch must be named in a
**retained-reason report** (receipt missing, not approved, FAIL, missing model, dirty vs
snapshot, unmerged history). Unexplained leftovers fail the gate; nothing is removed by force.

```bash
# For each task worktree, run the receipt-gated cleanup (dry-run first, then --apply):
node .claude/ukit/index/cleanup-task-worktree.mjs \
  --receipt <receipt-json> --approval <approval-json>          # dry-run: reports eligible/retained
node .claude/ukit/index/cleanup-task-worktree.mjs \
  --receipt <receipt-json> --approval <approval-json> --apply  # removes only that one verified task

# A worktree with NO verified receipt/approval is RETAINED with its reason — list it:
git worktree list          # every .worktrees/* entry must be named in the retained-reason report
git branch | grep handoff  # every handoff/* branch must be named in the retained-reason report
```

An unmerged `handoff/integration` branch is retained the same way: report it with its reason
(`unmerged history`), never delete it with `-D`.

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
Cleared: X receipt-gated tasks removed, staged changes unstaged.
Retained with reason: <list each surviving worktree/branch and why — receipt missing,
not approved, FAIL, missing model, dirty vs snapshot, unmerged history>.
Handoff docs reset. Ready for new cycle.
```

> Claude Code: spawn `ukit-small-task-maintainer` (haiku). omp: the `task` tool with `agent: "ukit-small-task-maintainer"`.
> Other tools: lite model, follow steps 1–5.

**Next:** `/ukit:handoff-create <new problem description>`
