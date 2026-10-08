Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: I3
Cursor: wave 1-2 landed (001 fix1 landed, 004 approved_minor + symlink fix); 006 worktree .worktrees/task-c99-006 created, implementer spawning
Next: implement 006 in worktree; then review 006 (fresh reviewer) + quick re-review 001; R5 push; Phase F archive
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
