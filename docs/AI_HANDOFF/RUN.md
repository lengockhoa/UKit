Command: handoff-fullstack
Goal: Find and fix 5 bugs, prioritising causes of UKit slowness / high resource use (hooks, index refresh, runtime scans).
Base: main
Phase: I4
Cursor: wave 1 done — TASK-001..005 PASS, copied back, twins synced, worktrees deleted; full yarn test running once (/tmp/c95-fulltest.log)
Next: when full test passes → commit wave 1 → R1/R2 reviewers (batches of 2, code-reviewer) per pending_review task
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
