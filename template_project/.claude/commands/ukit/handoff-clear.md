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

## Step 2 — Preserve staged owner work

Inspect `git diff --cached --name-only`. Unstage only explicitly identified run-owned
paths when necessary; leave unrelated staged changes untouched. Clearing does not authorize
reverting source, discarding dirty files, or changing host permissions.

## Step 3 — Preserve open work; archive only verified completion

Clearing is cancellation or pause, **not completion**. Read INDEX, PLAN, review reports and
verification/release evidence together. Pending, blocked, pending-review, changes-requested,
pending-release and failed integration obligations remain open under `docs/AI_HANDOFF/`.
A `done` summary alone is not proof. Do not move an incomplete cycle into completed history.

Only when every assigned obligation has independently verified terminal-success evidence,
use the fullstack F3 procedure: move the completed task records to
`docs/AI_HANDOFF/ARCHIVE/cycle-NN/`, run `archive-cycle` before resetting INDEX, preserve
SPEC/PLAN/LEDGER/source/review/evidence, and verify the resulting snapshot. Never prune prior
history. Legacy lowercase `archive/` and single-file histories are read-only provenance,
not authorization to resume old work or proof that the current cycle completed.

## Step 4 — Pause, or reset state files, without losing the backlog

If unfinished work remains open, keep SPEC, PLAN, LEDGER, INDEX and task reports intact.
Set `Paused: yes` in RUN.md, keep its actual phase and scope, and record the cancellation
reason plus the next recovery action. Update ACTIVE.md to say paused, not completed.
The existing pause marker releases continuation safely; do not manufacture `Phase: done`
or erase RUN.md to evade a completion predicate.

Only after the completed-cycle archive and evidence are verified may the active planning
files be reset to their templates and INDEX to its empty header. Preserve `_TEMPLATE.md`,
queued plans, amendments and every record not included in that completed archive.

Every file rewritten above is a state file — **verify the write** on each: read it back and
confirm the marker you just wrote (`Paused: yes`, the paused ACTIVE.md line, or, after a
verified completed archive, the empty INDEX header). On mismatch or read failure retry the
write once; on second failure STOP, report the actual error and retain all recovery records —
never leave unverified state files behind (same rule as handoff-fullstack's "State-file write
verification").

## Step 5 — Report

```
Cleared: X receipt-gated worktrees removed; unrelated staged changes preserved.
Retained with reason: <list each surviving worktree/branch and why — receipt missing,
not approved, FAIL, missing model, dirty vs snapshot, unmerged history>.
Open obligations: <IDs and recovery action; paused, not completed>.
Completed archive: <verified path, or none>.
```

> Claude Code: spawn `ukit-small-task-maintainer` (haiku). omp: the `task` tool with `agent: "ukit-small-task-maintainer"`.
> Other tools: lite model, follow steps 1–5.

**Next:** `/ukit:handoff-create <new problem description>`
