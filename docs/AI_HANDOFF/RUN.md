Command: handoff-fullstack
Goal: Autonomously reproduce, fix, independently review and ship distinct real core-hook bugs; seek >=15 without fabricated quota.
Base: main
BaseSHA: f0d4c08f03aadb79b09ac62ef0838446357bf6dd
Cycle: C97
Phase: R4.5
Cursor: C97 — count11;007 final review3 critical_block after both fixes, architectural reassessment only;010/013 final fix r2 active;014 approved waits slot;live doc-contract timeouts under investigation
Next: Collect010/013 final fixes, land complete actual merge-base patches, sync twins, verify/review;014 next free slot. Collect007 safe rollback reassessment and doc timeout cause;007/011/016/017 cannot pass on unapproved shell content. Finish other safe work before escalation.
ExitPredicate: all(index:all-done, git:clean)
MaxParallelAgents: 2
QuietScans: 0/2
EvidenceLedger: docs/AI_HANDOFF/benchmark/C97-evidence.json
