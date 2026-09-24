Command: handoff-fullstack
Goal: Full source audit — debug and fix all defects found, then ship a new version so work can continue
Base: main
Phase: P2
Cursor: P2 final — plan-review R2 findings applied at loop cap (template_user+LICENSE+docs-subdirs→TASK-013, session-start.md→TASK-011 glob, .codex→TASK-012, counts corrected, installed mirrors named audit-only); Round 3 logged; all validators ok
Next: P3 — commit planning artifacts, then wave 1: TASK-001..014 parallel executors
ExitPredicate: all(index:all-done, git:clean)
