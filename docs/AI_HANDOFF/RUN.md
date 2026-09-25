Command: handoff-fullstack
Goal: Execute decision-first-runtime G1 slice (DR-02): versioned state/event/continuation/order/permission/retry semantics contract + storage ADR + tests. Invalid transitions/cycles/unsafe retry rejected; crash windows spelled out; format prototype migration repeatable. off default. Scoped to omp per G0 verdict.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md, PLAN.md (Model-Tier Guard Override, OVERRIDE_APPROVED_BY: human), tasks/TASK-001..004, INDEX.md, ACTIVE.md written; all 4 tasks ready
Next: Phase 3 — execute wave 1 (TASK-001 ∥ TASK-002), then wave 2 (TASK-003 ∥ TASK-004); yarn test at wave boundary
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
