Command: handoff-fullstack
Goal: Execute ukit-memory W2 slice (M02-01..M02-06): safe writes (mutateMemory), corrupt/quarantine handling, versioned schema extension, redact/reject on all write entry points, lifecycle archive/forget/purge + tombstones, deterministic write-classification.
Base: main
Phase: P2.5
Cursor: P2 planning done — SPEC.md + PLAN.md + tasks/TASK-001..008 written, INDEX/ACTIVE updated; budget validator: 5 ok, 3 dismissed-with-reason (TASK-002/004/005)
Next: spawn code-reviewer for plan review (REVIEW_TARGET_TYPE=plan on PLAN.md + SPEC.md + tasks/)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/1
