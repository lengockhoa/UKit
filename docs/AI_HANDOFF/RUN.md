Command: handoff-fullstack
Goal: Execute ukit-memory W4 slice — JSON branch (G3 verdict=json): M04-J1 guarded RMW hardening + bounded cache/index + safe backup/restore + corruption diagnostic; M04-01 migration v1→v2 separation with deterministic mapping, dry-run, idempotency, tombstone precedence. M04-S1/S2 (SQLite EXP) skipped per G3.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md, PLAN.md (Model-Tier Guard Override, OVERRIDE_APPROVED_BY: human), tasks/TASK-001..006, INDEX.md (6 ready, 3 waves), ACTIVE.md written
Next: plan review — spawn code-reviewer (REVIEW_TARGET_TYPE=plan) on PLAN.md + SPEC.md + tasks; then Phase 3 wave 1 (TASK-001 ∥ TASK-002)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
