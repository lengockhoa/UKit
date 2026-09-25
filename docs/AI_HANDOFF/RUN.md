Command: handoff-fullstack
Goal: Execute data-foundation W1 G1 slice (DF-02/03 semantics + privacy): versioned envelope/registries/trace fixtures + pre-persistence privacy classifier/redactor + compatibility test; flag off, no producer migration.
Base: main
Phase: P2.5
Cursor: handoff-planner wrote canonical SPEC.md (G1-FR01–05), PLAN.md (2 waves, Model-Tier Guard Override OVERRIDE_APPROVED_BY: human), tasks/TASK-001..003 (all ready, disjoint ownership), INDEX.md, ACTIVE.md
Next: Phase 2 gate — independent plan review of docs/AI_HANDOFF/PLAN.md + SPEC.md (REVIEW_TARGET_TYPE=plan); on approval begin Phase 3 wave W1 (TASK-001 ∥ TASK-002)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
