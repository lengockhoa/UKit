Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: P3
Cursor: wave 0 batch 0 — P2.5 plan Approved round 1
Next: P3 commit plan via small-task agent, then I1/I2 wave 1 (001,002 then 003,004; maxParallel=2)
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
