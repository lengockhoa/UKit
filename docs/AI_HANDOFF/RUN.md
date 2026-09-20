Command: handoff-fullstack
Goal: Handle remaining bugs in docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md (deferred findings + residual risks), test, verify, then archive the report file.
Base: main
Phase: I3 — W1 batch1 done (T001 gate-first fast path, T002 watchdog detach 2050ms→40ms; commit 38dda2ee); batch2 running T003+T004
Cursor: watchdog armed (96239b51); report read — most F-findings already fixed in lane-B (commit 4b843f8d, TASK-233..236); remaining scope = deferred findings (SessionEnd residual spawns, 4 unmeasured hooks) + residual risks (budget-suffix honoring, failure-taxonomy watch)
Next: collect T003+T004 → copy-back → wave commit → W2 T005 → I4 → reviews
