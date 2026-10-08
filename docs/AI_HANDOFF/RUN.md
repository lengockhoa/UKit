Command: handoff-fullstack
Goal: C99 sub-agent token/cost audit — analyzer script over Claude Code transcripts (main vs subagent usage, cache, fan-out, depth, duplication) + docs/analysis/SUBAGENT-COST-AUDIT.md from measured data.
Base: main
Phase: R3
Cursor: all 6 tasks landed on main; 006 doc check-doc PASS vs snapshot, 27 tests pass; 006 review starting
Next: collect 006 review verdict; fix loop if changes_requested; R5 INDEX done + push; Phase F archive
ExitPredicate: all(index:all-done, git:clean, file-exists:docs/analysis/SUBAGENT-COST-AUDIT.md)
QuietScans: 0/2
