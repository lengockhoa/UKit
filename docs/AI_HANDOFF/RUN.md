Command: handoff-fullstack
Goal: Find and fix the root cause of the recurring API error — gateway returns HTTP 200 with a JSON body that is not an Anthropic Message (888 bytes, request-id absent) after a streaming request died on StreamIdleTimeoutError (no stream events for ~300s) — and add durable guards so this error class stops recurring.
Base: main
Phase: I3
Cursor: wave 1 done (TASK-011 PASS, TASK-012 PASS; commit 47da489; release-core 1457/1457 in main tree) — batch 2 (TASK-013) running in .worktrees/task-013
Next: on TASK-013 report → copy-back + delete worktree → wave 2 commit → I4 consolidate → R1-R5 review
