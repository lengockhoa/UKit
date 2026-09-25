Command: handoff-fullstack
Goal: Execute ukit-memory W6 slice (M06-01..M06-05): feature flags off/shadow/canary/default, end-to-end matrix, security/privacy review, canary review + kill switch, release prep. Gate G6 — final ukit-memory wave.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md, PLAN.md (Model-Tier Guard Override, OVERRIDE_APPROVED_BY: human), tasks/TASK-001..005, INDEX.md, ACTIVE.md written; wave map W1: 001∥002, W2: 003∥004, W3: 005
Next: plan review (code-reviewer, REVIEW_TARGET_TYPE=plan) → then Phase 3 wave 1 execution
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
