Command: handoff-fullstack
Goal: Fix Windows hook failure: .sh hook steps are spawned directly (no shebang on win32) so every fail-closed .sh gate dies at spawn and denies all Edit/Write/Bash; spawn via bash on win32 and degrade (not deny) when a gate cannot start.
Base: main
Phase: R2
Cursor: I3/I4 done — TASK-001..004 PASS, copied back, twins synced, committed (INDEX pending_review); review batch 1 = TASK-001 + TASK-002 (opus reviewers)
Next: review batch 2 = TASK-003 + TASK-004; auto-fix loop if needed; R5 push; F docs/archive; release 3.4.22
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
