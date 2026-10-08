Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: I3
Cursor: wave 1 batch 1 — 002 landed (afdab8a5, manual: land-worktree.mjs hardcodes TASK-C97-NNN); 001 running
Next: collect 001, land manually same way, then batch 2 = 003+004
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
