Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: I3
Cursor: wave 1 done — all 14 audit tasks PASS (~86 defects fixed); committed 5fa8626b; wave 2 next (TASK-015 release)
Next: I3 wave 2 — worktree task-015 + feature-implementer (version bump + npm publish)
ExitPredicate: all(index:all-done, git:clean)
