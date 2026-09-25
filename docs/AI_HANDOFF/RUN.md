Command: handoff-fullstack
Goal: Execute decision-first-runtime G3 slice (DR-05): decision scheduling — deterministic filter + bounded scheduler + small registered semantic decisions/fallback. Burst coalesced without terminal drops; low confidence/timeout fails safe; local gateway cost/latency measured. Disable scheduler independently. omp-scoped.
Base: main
Phase: P2.5
Cursor: P2 planning written — SPEC.md, PLAN.md (Model-Tier Guard Override approved), TASK-001..004, INDEX (4 ready, W1∥W2), ACTIVE.md
Next: spawn code-reviewer for independent plan review (P2.5, round 1), then Phase 3 wave W1
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
