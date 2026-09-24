Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 batch 6 done — TASK-011 PASS (10 defects), TASK-012 PASS (2 defects); committed b08763d3; batch 7 next (TASK-013+014, last wave-1 batch)
Next: I3 wave 1 batch 7 — worktrees task-013, task-014 + feature-implementer ×2
ExitPredicate: all(index:all-done, git:clean)
