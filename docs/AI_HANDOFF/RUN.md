Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: I3
Cursor: 002,003,005 approved_minor; 001 fix1 running (nudged); 004 review starting
Next: review 004; land 001 fix + re-review; wave 3 = 006 after 001 fix landed
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
