Command: handoff-fullstack
Goal: Drain the entire docs/AI_HANDOFF/queued/ backlog — run ALL queued items as sequential cycles: ukit-memory (C55, W0 slice first) → decision-first-runtime → data-foundation. "Done" = whole queue processed, not one cycle.
Base: main
Phase: I3
Cursor: wave 1 done — TASK-001 PASS (inventory), TASK-002 PASS (fixtures); committed 37472e94; worktrees cleaned
Next: wave 2 — TASK-003 baseline harness+report (worktree + feature-implementer)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
