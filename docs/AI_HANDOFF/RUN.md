Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — confirmed count3;004 complete patch landed c3d34d19, independent review running;008 executor active; module4 review/module5/6 planning
Next: Collect004 independent review and008 report; after004 approval execute005/006/007 within max2 slots; collect module4/5/6 reviews; continue through shipping.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
