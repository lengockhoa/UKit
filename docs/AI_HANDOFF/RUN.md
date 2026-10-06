Command: handoff-fullstack
Goal: Find and fix 5 bugs, prioritising causes of UKit slowness / high resource use (hooks, index refresh, runtime scans).
Base: main
Phase: I1
Cursor: P2.5 Approved (round 1, 4 minor notes) — plan committed in P3
Next: I1/I2 — single wave of TASK-001..005, batches of 2 (maxParallelAgents=2); then I3 worktrees + feature-implementer
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
