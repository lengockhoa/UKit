Command: handoff-fullstack
Goal: Execute data-foundation W2 G2 slice (DF-04/05 recorder + durability): bounded emit/queue/writer and integrity/recovery/rotation/retention; minimal observer adapter; overhead benchmark, no hook hang/unsafe fsync, kill/disk-full/backpressure tests, hard cap + explicit gaps; rollback recorder=off.
Base: main
Phase: P2.5
Cursor: C72 planned — SPEC (G2-FR01–06), PLAN (+override), tasks/TASK-001..003 ready (W1: 001∥002, W2: 003 dep 002); audit verified C54 recorder/segments/adapters on disk; gaps: overhead comparison, observer seam, real fault injection
Next: plan review (REVIEW_TARGET_TYPE=plan) then Phase 3 execute wave 1
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
