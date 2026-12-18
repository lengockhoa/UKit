# /ukit:handoff-status — Dashboard (read-only)

**Role: OBSERVER**
**Tool: any**
**Model: lite model** (haiku · unic-lite — read-only, no writes)

---

Read and display current handoff state. Do NOT modify any files.

## Read

1. `docs/AI_HANDOFF/ACTIVE.md` → cycle ID, goal, base branch
2. `docs/AI_HANDOFF/INDEX.md` → all tasks + statuses
3. `docs/AI_HANDOFF/RUN.md` → fullstack run cursor: `Phase:` ≠ `done`/`blocked` means a run is open (the Stop gate is finite and releases on STOP/blocker; the cursor's `Next:` is where it resumes)
4. `docs/AI_HANDOFF/SPEC.md` → spec exists/fresh (one line)
5. `git worktree list` → open worktrees
6. `git branch | grep handoff/` → open handoff branches

## Report

```
━━━ Handoff Status ━━━━━━━━━━━━━━━━━━━━━━━━
Cycle:  <ID>   Base: <branch>   Date: <date>
Goal:   <goal>
Run:    <Phase — or "no live cursor">
Spec:   <present | missing>

Tasks:
  ✅ done          TASK-001  <name>
  🔄 pending_review TASK-002  <name>
  🔧 in_progress   TASK-003  <name>
  🔴 blocked       TASK-004  <name>
  ⏳ ready         TASK-005  <name>

Summary: X done / Y pending_review / Z in_progress / ... / N total

Worktrees open:
  .worktrees/task-002  [handoff/task-002]
  .worktrees/task-003  [handoff/task-003]

Integration branch: handoff/integration [exists | not created yet]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Next action:
  pending_review tasks → /ukit:handoff-review
  ready tasks          → /ukit:handoff-implement
  all done             → /ukit:handoff-clear
  no active cycle      → /ukit:handoff-create <description>
```

> Claude Code: spawn `ukit-small-task-maintainer` (haiku) with the above prompt. omp: the `task` tool with `agent: "ukit-small-task-maintainer"`.
> Other tools: use lite model, run the reads above, format the report.
