Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count13;014 APPROVED (opus vs sonnet, 108/108, samples no trigger) counted;013 final review CHANGES-REQUESTED (stale claim rm TOCTOU), repairs exhausted, blocked uncounted;010 approved;007 exhausted blocked;018 landed (canonical 43/43, patched median 288ms vs 13076ms baseline), independent review assigned c97-code-review-007
Next: Collect 018 opus review; decide 013/007 safe-subset disposition (no third repair, no unsafe publication); then integration and release chain.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
