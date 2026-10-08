Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: I3
Cursor: wave 2 done — 005 landed; 001 fix1 running; reviews of 002/003/004/005 next
Next: land 001 fix; review 002,003,004,005; wave 3 = 006 (needs 004+005 landed)
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
