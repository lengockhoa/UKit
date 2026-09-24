Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 batch 2 done — TASK-003 PASS (7 defects), TASK-004 PASS (10 defects); committed 920c6ea3; batch 3 next (TASK-005+006)
Next: I3 wave 1 batch 3 — worktrees task-005, task-006 + feature-implementer ×2
ExitPredicate: all(index:all-done, git:clean)
