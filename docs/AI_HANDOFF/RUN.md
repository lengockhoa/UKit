Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: I3
Cursor: wave 2b committed (08bdfb23: C94-006 audit PASS, 724 doc/manifest tests green); wave 3 C94-008 running in .worktrees/task-c94-008; green-d (post-REFACTOR GREEN re-run) running read-only
Next: I3 wait for impl-c94-008 + green-d; copy back, commit wave 3; then wave 4 C94-007 (release 3.4.14 prep, CHANGELOG, consistency test); I4; R1-R5 (independent code-reviewer per task incl. brief-conformance check of advisor-plan vs user's original description); Phase F; ship 3.4.14 (push, tag, gh release, npm publish, verify-release --post-publish). NEVER run `ukit install` on main. End state: git clean, no worktrees/branches/stash
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
