Command: handoff-fullstack
Goal: Finish ALL pending handoff tasks (C91 26 + C92 13), then clean docs — zero pending tasks.
Base: main
Phase: I3
Cursor: resume — INDEX synced (8 pending_review, 31 ready), C92 folded in, conflicts serialized
Next: wave 1 batch 1 — execute TASK-C91-009 (worktree task-c91-010 has partial WIP) + TASK-C91-011; worktrees .worktrees/task-*; copy-back per 3c; commit per wave
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
