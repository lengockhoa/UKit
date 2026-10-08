Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: I3
Cursor: wave 2 — 005 implementing; reviewer for 001 running (early review of landed wave 1)
Next: collect 005 + 001 verdict; land 005; review 002/003/004; wave 3 = 006; then R5
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
