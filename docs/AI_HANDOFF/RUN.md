Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: F
Cursor: auto-fix round 2 (routing: implement-order gate, catalog signals) committed; rev2-skill done; rev2-guard restarted (002 guard + 007/008 + round-2 routing); rollout.test.js failure under investigation via release:verify
Next: collect rev2-guard report; fix remaining (round 2 is last, record leftovers honestly); resolve rollout.test failure; full verify (release-core, test:artifact, release:verify, docs:render:check, sync-mirror --check); STATUS/WORKLOG mention unic-decision follow-up queued + auto-fix round; Phase F (2 quiet scans, archive cycle, Phase: done); ship 3.4.14. NEVER run ukit install on main. End: git clean, no worktrees/branches/stash
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 1/2
