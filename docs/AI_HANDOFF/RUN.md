Command: handoff-fullstack
Goal: Run all queued cycles — C27 = CI-201..206 (Code Intel P1 depth), then CI-3xx/DOC groups per INDEX.md queue
Base: main
Phase: implement
Cursor: cycle 27 wave 0 committed @0cb993e (TASK-201/204/205 pending_review; fixed artifact-ref allowlist for TASK-001 placeholder); wave 1 in flight — TASK-202 + TASK-203 executors in .worktrees/task-202, .worktrees/task-203
Next: when wave-1 executors return, copy back, run wave-1 boundary full yarn test, commit, then launch TASK-206 executor
