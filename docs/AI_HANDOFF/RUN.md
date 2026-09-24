Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 batch 1 — plan committed 7cdfa467; spawning TASK-001+TASK-002 (maxParallelAgents=2 → 7 batches)
Next: I3 wave 1 batch 1 — feature-implementer in worktrees task-001, task-002
ExitPredicate: all(index:all-done, git:clean)
