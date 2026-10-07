Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11; 007 recovery/013 landed 01b6b818 and independent review running; 010 executing; 014 additive plan review; 011 after 007, then integration and ship
Next: Collect 007 auto-fix r1 and 013 evidence; land and independently review; execute 010 and 011 when slots/dependencies permit; finish 016 integration and 017 mandatory ship; resolve legacy deferrals and quiet scans.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
