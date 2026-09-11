Command: handoff-fullstack
Goal: Find and fix the root cause of the recurring API error — gateway returns HTTP 200 with a JSON body that is not an Anthropic Message (888 bytes, request-id absent) after a streaming request died on StreamIdleTimeoutError (no stream events for ~300s) — and add durable guards so this error class stops recurring.
Base: main
Phase: I3
Cursor: plan committed 093f91b; wave 1 batch 1 (TASK-011, TASK-012) running in .worktrees/task-011 + .worktrees/task-012; conflict check passed (3 tasks file-disjoint)
Next: on both reports → 3c copy-back + delete worktrees → 3d wave commit → batch 2 (TASK-013) → I4
