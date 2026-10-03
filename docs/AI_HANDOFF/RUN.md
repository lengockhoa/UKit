Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: I3
Cursor: wave 1 committed (841557c1: C94-001/002/003 PASS, release-core env issues fixed — mirror sync + root policy re-render); wave 2 batch [C94-004, C94-005] running in .worktrees/task-c94-004/005
Next: I3 wait for impl-c94-004 + impl-c94-005; copy back, sync mirror (node scripts/install/sync-installed-mirror.mjs), verify, remove worktrees+branches; then C94-006 (GREEN/trigger-accuracy audit); wave 3 C94-008; wave 4 C94-007; I4; R1-R5; Phase F; release 3.4.14. NEVER run `ukit install` on main (wipes root CLAUDE.md/AGENTS.md policy mirror; use sync-installed-mirror + yarn docs:render). End state: git clean, no worktrees/branches/stash
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
