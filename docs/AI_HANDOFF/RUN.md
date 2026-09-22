Command: handoff-fullstack
Goal: UKit must never overwrite the user's chosen Claude Code permission mode (defaultMode) on install/update.
Base: main
Phase: I3
Cursor: root cause found — diffPlan.js merge_env_overwrite_with_backup clobbers permissions.defaultMode; implementing preservation
Next: edit diffPlan.js + add tests, run tests, commit
QuietScans: 0/2
