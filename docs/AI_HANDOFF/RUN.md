Command: handoff-fullstack (fix cycle)
Goal: Fix all 23 bugs from REPORT-C80-bug-sweep.md, then ship (push → release → npm publish).
Base: main
Phase: ship
Cursor: all fixes verified (index 411 + agentRuntime 253 + installPipeline 140 green); version 3.0.11, changelog+worklog updated
Next: commit → push → tag → GitHub release → npm publish → parity verify
ExitPredicate: all(index:all-done, git:pushed, release:published, npm:published, versions:parity)
QuietScans: 2/2
