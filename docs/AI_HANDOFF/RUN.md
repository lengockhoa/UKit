Command: handoff-fullstack
Goal: Full-project re-audit for real execution-path bugs (>=20 if evidence supports); read-only, no fixes.
Base: main
Phase: done
Cursor: cycle-90 complete — 20 bugs confirmed in REPORT-C90-bug-sweep.md; audit was read-only so no tasks queued
Next: triage REPORT-C90 into fix tasks (queue the highs first: C90-01, C90-04, C90-08, C90-11, C90-12, C90-14)
ExitPredicate: all(file-exists:docs/AI_HANDOFF/REPORT-C90-bug-sweep.md, git:clean)
QuietScans: 2/2
