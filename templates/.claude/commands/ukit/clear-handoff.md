# /ukit:clear-handoff

Spawn **ukit-small-task-maintainer** (Haiku / unic-lite) to archive and reset the cycle.

---

Spawn Agent:
- `subagent_type: ukit-small-task-maintainer`
- `model: haiku`
- `prompt`:

```
Clear the current handoff cycle.

1. Read docs/AI_HANDOFF/INDEX.md
   → If any task is in_progress or pending_review → WARN human, ask to confirm before proceeding

2. Cleanup worktrees:
   git worktree list | grep handoff/
   For each .worktrees/task-xxx:
     git worktree remove .worktrees/task-xxx --force
     git branch -D handoff/task-xxx
   git worktree prune

3. Archive cycle:
   Write docs/AI_HANDOFF/archive/cycle-NNN.md:
     # Cycle NNN — <YYYY-MM-DD>
     ## Summary: <1 paragraph>
     ## Tasks: <INDEX.md table>
   If archive/ has > 3 files → delete oldest, append 1-line to HISTORY.md

4. Reset state files:
   PLAN.md       → "# PLAN\n_(empty)_"
   INDEX.md      → empty table header
   ACTIVE.md     → "# ACTIVE\n_(no active cycle)_"
   tasks/TASK-*.md → delete all (keep _TEMPLATE.md)

5. Report: cycle archived, worktrees removed, ready for new cycle
```

After agent completes:
> Ready for new cycle → `/ukit:create-handoff <description>`
