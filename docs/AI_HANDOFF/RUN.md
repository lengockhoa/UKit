Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count7; 006 landed 23f0afd2 review running; 007 executing; 005 executing; module4 round2 findings being applied; modules 5/6 approved
Next: Collect 008 review, 005/006 reports+reviews; 007 then 011 after slots free; module4 round2, module5/6 round2; then 009/010/012/013/016/017 and ship.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
