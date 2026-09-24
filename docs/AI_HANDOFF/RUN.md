Command: handoff-fullstack
Goal: Drain the entire docs/AI_HANDOFF/queued/ backlog — run ALL queued items as sequential cycles: ukit-memory (C55, W0 slice first) → decision-first-runtime → data-foundation. "Done" = whole queue processed, not one cycle.
Base: main
Phase: P2
Cursor: cycle C55 planned — SPEC.md + PLAN.md + TASK-001..004 written, all validator-ok, INDEX/ACTIVE updated; remaining queue: decision-first-runtime, data-foundation
Next: plan review (code-reviewer, REVIEW_TARGET_TYPE=plan) then Phase 3 executor on wave 1: TASK-001 + TASK-002
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
