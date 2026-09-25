Command: handoff-fullstack
Goal: Execute decision-first-runtime G2 slice (DR-03,04): opt-in owned process supervisor — bounded output artifacts, lifecycle, cancellation, restart reconciliation; silent-live/stall/timeout/cancel/descendant/ENOSPC/crash matrix; kill switch. omp-scoped per G0.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md, PLAN.md (override block), tasks/TASK-001..004 (all ready), INDEX.md, ACTIVE.md written. Baseline main @ 32d1a874, package 3.0.8.
Next: P3 execute Wave 1 — TASK-001 (artifacts.js) + TASK-002 (liveness.js) in parallel
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
