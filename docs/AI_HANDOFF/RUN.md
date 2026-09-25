Command: handoff-fullstack
Goal: Sweep entire codebase for ≥20 crash-causing bugs with rootcause+evidence, plan and fix them now.
Base: main
Phase: R2
Cursor: implement complete — 15/15 PASS, 8 waves committed, INDEX all pending_review
Next: R2-R4 review of 15 tasks in batches of 2 (code-reviewer per task)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
