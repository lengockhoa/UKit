Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: I3
Cursor: wave 2a committed (9834a068); C94-006 audit: fresh-agent evidence collected (GREEN A/B/C all stayed docs/tests-only; trigger 6/6 + 7/7; scenario B hit a host safeguard error twice, re-run ok — recorded as limitation); impl-c94-006 recording audit + REFACTOR counters in .worktrees/task-c94-006
Next: I3 wait for impl-c94-006; copy back, sync mirror (node scripts/install/sync-installed-mirror.mjs), verify, commit wave 2b; then wave 3 C94-008; wave 4 C94-007; I4; R1-R5; Phase F; release 3.4.14. NEVER run `ukit install` on main. End state: git clean, no worktrees/branches/stash
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
