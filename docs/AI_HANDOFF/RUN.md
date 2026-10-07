Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11; 007 r2 reviewer a38478da5fd0378e6 active; 013 review found reclaim race/unbounded retry, executor r1 active; 010 executor active; 014 plan reviewer a3c5b5e3925c44fb3 active (candidate, not counted); duplicate stale reviewers stopped
Next: Collect 007 r2 verdict and 013 r1/010 reports; checked complete-patch landing + twins + independent reviews; 011 after 007 and 014 after plan approval/slot; then 016/017 integration/ship, legacy backlog disposition and quiet scans.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
