Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 batch 4 done — TASK-007 PASS (10 defects), TASK-008 PASS (6 defects); committed 7935f8ae; batch 5 next (TASK-009+010)
Next: I3 wave 1 batch 5 — worktrees task-009, task-010 + feature-implementer ×2
ExitPredicate: all(index:all-done, git:clean)
