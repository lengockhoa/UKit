Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R1
Cursor: C97 module 1 — both executor RED/GREEN patches landed from complete base-relative diffs; installed twins cmp equal; two independent Opus reviews running; confirmed count still 0
Next: Collect independent TASK-C97-001/002 reviewer reruns, fix any findings within bounded rounds, run one mandatory wave yarn test and merge actual evidence ledger. Then automatically expand module 2 and continue queued modules through shipping.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
