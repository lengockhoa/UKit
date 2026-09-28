Command: handoff-fullstack
Goal: Finish ALL pending handoff tasks (C91 26 + C92 13), then clean docs — zero pending tasks.
Base: main
Phase: I4
Cursor: 38/39 tasks PASS + committed; TASK-C92-013 in flight; INDEX.md synced (37 pending_review + 1 in_progress + 001..008 pending_review from earlier)
Next: on C92-013 completion — copy back, commit, mark pending_review; then Phase 4 review: batch code-reviewer agents (max 2 parallel), model must differ from executor (devin/swe-2 — use reviewer default), re-run each task's Verification Commands, append verdicts, then R4.5 fix loop
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
