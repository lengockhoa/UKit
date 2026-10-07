Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11;007 final fix r2 landed3e7def86 awaiting final independent review;010 review2 changes_requested and final fix r2 active;013 final fix r2 active;014 approved plan waits slot
Next: Collect007 final review and010/013 final fixes;land complete patches using actual merge-base, sync twins, verify and independently review;014 in next free slot,011 after007 approval;016/017 integration+ship and final disposition/quiet scans.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
