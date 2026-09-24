Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 batch 5 done — TASK-009 PASS (7 defects), TASK-010 PASS (10 defects); committed 1f564c41; batch 6 next (TASK-011+012)
Next: I3 wave 1 batch 6 — worktrees task-011, task-012 + feature-implementer ×2
ExitPredicate: all(index:all-done, git:clean)
