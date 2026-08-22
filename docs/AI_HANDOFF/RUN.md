Command: handoff-fullstack
Goal: Ship a full-parity omp (Oh My Pi) adapter for UKit and remove the Antigravity adapter completely.
Base: main
Phase: I3
Cursor: wave 1 batch 1 — TASK-001/002/003/005 PASS copied back, worktrees+branches removed; TASK-004 still running. Orchestrator also rmdir'd templates/.antigravity/{rules,} + templates/adapter-presets/antigravity (untracked+empty, so invisible to the worktree agent). grep allowlist = exact 8 files.
Next: collect TASK-004 return -> 3c copy-back -> 3d wave-1 commit (git add -A PLUS git add -f templates/.omp/AGENTS.md) -> wave 2 (TASK-006, TASK-007)
