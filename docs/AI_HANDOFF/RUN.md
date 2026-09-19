Command: handoff-fullstack
Goal: Run all queued cycles — C27 done (CI-201..206); C28 = DOC-201..206 in flight; then DOC-3xx; CI-3xx gated on 2 release cycles
Base: main
Phase: implement
Cursor: cycle 28 planned+committed @1c531c6; wave 0 in flight — TASK-209 + TASK-211 executors in .worktrees/task-209, .worktrees/task-211
Next: copy back wave-0 results, boundary yarn test + commit, then wave 1 (TASK-207/208/212), wave 2 (TASK-210), review, archive
