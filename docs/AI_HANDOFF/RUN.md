Command: handoff-fullstack
Goal: Find and fix 5 bugs, prioritising causes of UKit slowness / high resource use (hooks, index refresh, runtime scans).
Base: main
Phase: R4.5
Cursor: reviews done — TASK-001..004 approved/approved_minor (INDEX done); TASK-005 changes_requested (non-integer persisted scannedSize throws → probe stuck); fix round 1 starting
Next: R4.5 round 1 — feature-implementer on TASK-005 in fresh worktree; copy back + twin sync; commit; re-review TASK-005 only; then R5 push + Phase F
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
