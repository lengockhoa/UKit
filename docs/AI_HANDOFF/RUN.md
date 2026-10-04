Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: F
Cursor: C94 archived to archive/cycle-94, cycle-89 folded into HISTORY; templates reset; next: full verify on final state then ship 3.4.14
Next: yarn release:verify (alone, no other load) -> commit archive -> push main+tag v3.4.14 -> gh release -> npm publish --dry-run + publish -> verify-release --post-publish -> Phase: done. NEVER run ukit install on main. End: git clean, no worktrees/branches/stash
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 2/2
