Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — confirmed count6 (004 approved3 roots, c3d34d19); 005 and 008 executors active (2/2); module4 plan round1 Issues Found, planner revising; module5/6 plans await independent review
Next: Collect 005/008 reports + independent reviews; execute 006/007 as slots free; send revised module4 for round2 and module5/6 for plan review; continue through shipping.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
