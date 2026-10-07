Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count7; 008 approved-minor (twin test guarded); 005/006 executors active; module4 round2 pending, module5/6 revised, round2 pending
Next: Collect 008 review, 005/006 reports+reviews; 007 then 011 after slots free; module4 round2, module5/6 round2; then 009/010/012/013/016/017 and ship.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
