Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 module1 — 001 fix1 safely landed and independently approved82/82 + cmp0; 002 approved56/56; confirmed count2; 003 executor running; additive module2 plan independent review running
Next: Collect executor003 complete patch, safely land and independently review. Reverify full wave once after reviewed validator repair. Collect module2 plan verdict, execute004 then disjoint005/006, continue remaining modules through shipping.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
