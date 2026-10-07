Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11;007 final fix r2 executing (a6271d66b5b8c1420);010 fix r1 executing (a00fb64d4bc0c4bf9);013 r2 changes_requested (live .claim age-only steal), final fix waits slot;014 plan approved r2, waits slot
Next: Collect007/010 fixes; activate013 final fix after slot free; complete checked base-relative patches, sync twins, verify and review; then014 and011 (depends007);016/017 integration+ship; preserve legacy deferrals, quiet scans and immutable predicate.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
