Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 batch 3 done — TASK-005 PASS (11 defects), TASK-006 PASS (8 defects); committed bc2a68c2; batch 4 next (TASK-007+008)
Next: I3 wave 1 batch 4 — worktrees task-007, task-008 + feature-implementer ×2
ExitPredicate: all(index:all-done, git:clean)
