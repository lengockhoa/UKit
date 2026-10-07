Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11;010 and013 recovery landed90b21428, reviewing;007 critical r2 findings assigned final fix round2;014 plan round1 applied, round2 reviewing
Next: Collect007 final recovery,010/013 verdicts and014 plan approval; execute014 when slot available,011 after007 approved;016/017 integration+ship; legacy deferrals/quiet scans unchanged.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
