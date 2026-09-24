Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 batch 1 done — TASK-001 PASS (9 defects), TASK-002 PASS (2 defects); committed 828a93f8; batch 2 next (TASK-003+004)
Next: I3 wave 1 batch 2 — worktrees task-003, task-004 + feature-implementer ×2
ExitPredicate: all(index:all-done, git:clean)
