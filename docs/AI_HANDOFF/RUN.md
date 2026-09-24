Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: R4.5
Cursor: review done — 9 approved_minor; fix round 1 for TASK-006 (unlocked RMW), TASK-007 (mirror missing decl), TASK-011 (wrapper bypass), TASK-012/013/015 (stale-prose test scope + stale installed mirror)
Next: R4.5 round 1 batch A — worktrees task-006, task-007 + feature-implementer ×2
ExitPredicate: all(index:all-done, git:clean)
