Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: I3
Cursor: wave 1 batch 1 copied back to main (C94-001 PASS incl. quality follow-up, C94-002 PASS; uncommitted on main, tests green); batch 2 C94-003 running in .worktrees/task-c94-003
Next: I3 wait for impl-c94-003 report; copy back, remove worktree+branch; wave 1 commit (git add -A; commit "handoff: wave 1 — TASK-C94-001, 002, 003"); then wave 2 [004,005] then [006]; wave 3 008; wave 4 007. User goal: skill meets 100% of original brief; ship 3.4.14 git+npm after stable
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
