Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: P2.5
Cursor: round-2 findings applied without re-review (7 fixes, Plan Review Log Round 2 appended); docs only
Next: P3 commit plan (docs/AI_HANDOFF + docs/research) via ukit-small-task-maintainer, then I1-I2 wave plan and wave 1 (C94-001, 002, 003)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
