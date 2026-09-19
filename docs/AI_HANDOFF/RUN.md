Command: handoff-fullstack
Goal: Run all queued cycles — C27 = CI-201..206 (Code Intel P1 depth), then CI-3xx/DOC groups per INDEX.md queue
Base: main
Phase: implement
Cursor: cycle 27 wave 0 in flight — TASK-201 + TASK-204 executors running in worktrees .worktrees/task-201, .worktrees/task-204
Next: when each executor returns, copy back worktree changes, launch TASK-205 executor, then wave-0 boundary full yarn test + commit
