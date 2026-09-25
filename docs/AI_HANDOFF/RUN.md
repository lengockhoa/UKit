Command: handoff-fullstack
Goal: Execute data-foundation W3 G3 slice (DF-06/07 measurement/analytics): parsers + rebuildable index or stream aggregates, provenance/context/token/latency adapters, digest; deterministic rebuild vs canonical facts, unknown usage not 0, critical-path parallel test + cohort denominators; staged shadow; rollback derived cache/index without touching facts.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md, PLAN.md (+Override), tasks/TASK-001..003, INDEX.md (3 ready), ACTIVE.md written; audit-vs-queued confirmed gaps G-a store digest, G-b cohort denominators/UNKNOWN, G-c analytics stage binding/rollback, G-d adapter→digest chain
Next: spawn code-reviewer (REVIEW_TARGET_TYPE=plan) on PLAN.md + SPEC.md as separate agent; on APPROVED proceed to P3 executor waves W1 (TASK-001 ∥ TASK-002) then W2 (TASK-003)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
