Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: R
Cursor: auto-fix round 1 applied+committed (A skill, B router, C guard); worktrees/branches removed; re-review round 2 running (rev2-skill: brief table + 001/005/004 fixes; rev2-guard: 002 fixes + 007/008)
Next: collect rev2 reports; fix remaining (round 2 is last); full verify (release-core, test:artifact, release:verify, docs:render:check, sync-mirror --check); STATUS/WORKLOG mention unic-decision follow-up queued + auto-fix round; Phase F (2 quiet scans, archive cycle, Phase: done); ship 3.4.14. NEVER run ukit install on main. End: git clean, no worktrees/branches/stash
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
