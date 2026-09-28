Command: handoff-fullstack
Goal: Implement the deferred CENSUS playbook set — PB-U04 hillclimb, PB-U13 babysit, PB-U14 shipping, PB-U16 orchestrate, PB-U17 autopilot-full, PB-U18 autopilot-stack, PB-U22 worktree-cleanup, PB-U23 open-PR — all gated on RCC-01 contract + safety boundaries; product code allowed.
Base: main
Phase: implement
Cursor: cycle-88 planned — 8 tasks ready (wave 1: T-001..007 · wave 2: T-008 consolidation); SPEC.md + PLAN.md written; task-budget-validator 8/8 ok
Next: executor runs wave 1 (TASK-C88-001..007 parallel) → wave 2 (TASK-C88-008) → per-task review → done
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
