Command: handoff-fullstack
Goal: Find and fix the root cause of the recurring API error — gateway returns HTTP 200 with a JSON body that is not an Anthropic Message (888 bytes, request-id absent) after a streaming request died on StreamIdleTimeoutError (no stream events for ~300s) — and add durable guards so this error class stops recurring.
Base: main
Phase: R4.5
Cursor: batch A verdicts in — TASK-011 changes_requested (2 blocking), TASK-012 critical_block (3 blocking, live-verified). Fix round 1 running in .worktrees/task-011 + .worktrees/task-012; batch B (TASK-013 review) running in parallel; copy-back held until batch B verdict
Next: on all three → copy back fixes → commit fix round 1 → re-review 011+012 (opus ≠ sonnet) → R5 push or fix round 2
