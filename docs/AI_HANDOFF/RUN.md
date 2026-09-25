Command: handoff-fullstack
Goal: Deep full-codebase sweep — find ≥20 real execution-path bugs with rootcause+evidence, plan and fix them.
Base: main
Phase: P3
Cursor: C79 planning done — SPEC.md (22 FRs + 4 ST repins), PLAN.md, 17 ready tasks written (all Dependencies: none, file-disjoint, one wave)
Next: run independent plan review (REVIEW_TARGET_TYPE=plan on PLAN.md), then launch wave-1 executors on ready tasks
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
