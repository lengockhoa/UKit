Command: handoff-fullstack
Goal: Fix Windows hook failure: .sh hook steps are spawned directly (no shebang on win32) so every fail-closed .sh gate dies at spawn and denies all Edit/Write/Bash; spawn via bash on win32 and degrade (not deny) when a gate cannot start.
Base: main
Phase: I3
Cursor: wave 1 batch 1 — plan approved (2 rounds) + committed; TASK-001 + TASK-003 implementing in worktrees
Next: copy back 001+003, commit; then batch 2 = TASK-002 (needs 001) + TASK-004; then I4, R1-R5, F
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
