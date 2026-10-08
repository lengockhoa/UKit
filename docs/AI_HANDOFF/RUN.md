Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: I3
Cursor: R4.5 fix round 1 — 001 changes_requested (calls[] lacks depth); fix agent spawning; 005 implementing
Next: land 001 fix, tell 005 impl if depth matters, re-review 001; land 005; review 002/003/004; wave 3 = 006
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
