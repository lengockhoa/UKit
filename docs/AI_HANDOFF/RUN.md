Command: handoff-fullstack
Goal: Fix Windows hook failure: .sh hook steps are spawned directly (no shebang on win32) so every fail-closed .sh gate dies at spawn and denies all Edit/Write/Bash; spawn via bash on win32 and degrade (not deny) when a gate cannot start.
Base: main
Phase: P2.5
Cursor: P2 done — C96 planned (TASK-001..004; wave1 = 001,003,004; wave2 = 002); independent plan review running
Next: if Approved -> P3 commit plan (rename CHANGELOG heading at bump); if Issues Found -> planner revises once
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
