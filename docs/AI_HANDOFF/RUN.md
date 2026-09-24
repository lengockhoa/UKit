Command: handoff-fullstack
Goal: Drain the entire docs/AI_HANDOFF/queued/ backlog — sequential cycles: ukit-memory (C55 done+archived) → decision-first-runtime (C56, G0 feasibility/baseline slice) → data-foundation. "Done" = whole queue processed.
Base: main
Phase: P3
Cursor: C56 planning complete — SPEC.md + PLAN.md + tasks/TASK-001..005 written, INDEX 5×ready, ACTIVE planning_done. Wave 1: TASK-001+002+003 (parallel); wave 2: TASK-004 (dep 003) + TASK-005 (dep 001+002).
Next: independent plan review (REVIEW_TARGET_TYPE=plan) of PLAN.md, then executor picks wave-1 ready tasks
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
