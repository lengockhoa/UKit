Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: plan_review
Cursor: C97 module 1 planning_done — 2 ready tasks with budget dismissals; no implementation or RED evidence yet
Next: Independent Opus code-reviewer REVIEW_TARGET_TYPE=plan reviews canonical SPEC/PLAN/tasks; resolve findings, then run two disjoint Sonnet executors. After reviewed safe landing, expand queued module 2; retain all remaining audit modules through mandatory shipping.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
