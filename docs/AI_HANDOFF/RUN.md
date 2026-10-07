Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11;010 r1 landeddf82f2be and reviewing;013 final fix r2 activated;007 final fix r2 active;014 approved plan waits slot
Next: Collect007/013 final fixes and010 verdict;checked complete-patch landing using actual merge-base, twins, fresh verification/review;014 then011 after007;016/017 integration+ship and final disposition/quiet scans.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
