Command: handoff-fullstack
Goal: Finish ALL pending handoff tasks (C91 26 + C92 13), then clean docs — zero pending tasks.
Base: main
Phase: R4.5
Cursor: reviews so far — approved: C91-001/002/004/005(r2)/006/010/011; fixed round1: C91-003, 007, 008, 009 (need re-review); rate-limit killed RevC91012/13/14/15/16/17 — respawning
Next: re-review C91-003+007+008+009; review C91-012..026 then C92-001..013 pairs (max 2-3 parallel); then R5 push; Phase F docs+archive
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
