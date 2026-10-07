Command: handoff-fullstack
Goal: Fix Windows hook failure: .sh hook steps are spawned directly (no shebang on win32) so every fail-closed .sh gate dies at spawn and denies all Edit/Write/Bash; spawn via bash on win32 and degrade (not deny) when a gate cannot start.
Base: main
Phase: done
Cursor: C96 complete — 4/4 approved_minor, archived, release gate green, shipping 3.4.22
Next: none — run complete
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 2/2
