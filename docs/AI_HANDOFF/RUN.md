Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11; 009,012 approved; 007 auto-fix r1 running; 013 executing, 010 waits for a slot; 011 after 007; then 016/017 ship
Next: Collect 007 auto-fix r1 and 013 evidence; land and independently review; execute 010 and 011 when slots/dependencies permit; finish 016 integration and 017 mandatory ship; resolve legacy deferrals and quiet scans.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
