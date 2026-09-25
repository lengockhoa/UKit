Command: handoff-fullstack
Goal: Execute decision-first-runtime G4 slice (DR-06): VM vertical slice — compiler, 3-5-node DAG, durable cursor/continuation, idempotent logical consume. Dup/out-of-order + crash injection pass; routine transitions no external poll; ambiguous side-effects → recovery_required. off rollout. omp-scoped.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md (G4 FR01-07), PLAN.md (W1: 001∥002, W2: 003+004), tasks/TASK-001..004, INDEX.md, ACTIVE.md written
Next: Phase 3 — execute W1 (TASK-001 planCompiler ∥ TASK-002 vmEngine)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
