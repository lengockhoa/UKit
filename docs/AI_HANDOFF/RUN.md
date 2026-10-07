Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: I3
Cursor: C97 module 1 plan Approved Round2 — dispatching two disjoint Sonnet TDD executors from approved checkpoint; no RED/GREEN yet
Next: Execute TASK-C97-001 and TASK-C97-002 in task-owned worktrees, actual RED then minimal fix GREEN and targeted verification; safely land complete base-relative changes before independent Opus review and once-per-wave full test. Automatically expand module 2 and continue all queued modules through shipping.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
