Command: handoff-fullstack
Goal: Find and fix the root cause of UKit's image-reading (vision lane) failures — the model reads images fine, so the break is in UKit's own image pipeline.
Base: main
Phase: done
Cursor: Cycle 10 complete (2.3.12) — 4/4 tasks approved (006 after 1 fix round, 007 after 1 fix round, 008/009 approved_minor), pushed acfb002..6707daf, worktrees/branches clean. Post-cycle direct fixes (no handoff cycle): 2.3.13 Codex-catalog-deny (4f819ba) + 2.3.14 real transcript attachment/tool_result image shapes (2dfbe5e), both published to npm
Next: (none — awaiting user test of 2.3.14: `ukit install` per project, then send an image)
