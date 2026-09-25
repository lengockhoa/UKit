Command: handoff-fullstack
Goal: Execute ukit-memory W5 slice (M05-01..M05-03 core; M05-04/05 EXP optional per plan): MemoryHit provenance API (search/recall/expand), freshness resolver via source fingerprint+revision, dual-score eligibility-first ranking. Gate G5.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md (15 sections), PLAN.md (§1–§7 + Model-Tier Guard Override human), tasks/TASK-001..004 ready, INDEX wave map W1(001∥002)→W2(003)→W3(004), ACTIVE.md set. M05-04/05 deferred to W6/later (EXP, unbounded without own gates).
Next: spawn plan reviewer (REVIEW_TARGET_TYPE=plan) on docs/AI_HANDOFF/PLAN.md + SPEC.md; on approval proceed to Phase 3 wave 1 (TASK-001 ∥ TASK-002)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
