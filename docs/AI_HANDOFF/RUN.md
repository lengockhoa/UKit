Command: handoff-fullstack
Goal: Implement all remaining pending work — queued items and carried-over hardening residuals — leaving zero pending tasks.
Base: main
Phase: I3
Cursor: plan committed + approved (unic/bao-opus); wave 1 = TASK-C93-001/002/003, all independent → batch 1: 001+002, batch 2: 003
Next: spawn batch 1 worktrees + executors
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
