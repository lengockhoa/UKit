Command: handoff-fullstack
Goal: Find and fix the root cause of the recurring API error — gateway returns HTTP 200 with a JSON body that is not an Anthropic Message (888 bytes, request-id absent) after a streaming request died on StreamIdleTimeoutError (no stream events for ~300s) — and add durable guards so this error class stops recurring.
Base: main
Phase: R4.5
Cursor: fix round 1 committed 5189c58 (TASK-011 + TASK-012, all 5 blocking findings resolved; + TASK-013 trivial minors); release-core 1473/1473; TASK-013 approved_minor; re-review of TASK-011 + TASK-012 running (round 1 of max 2)
Next: on re-review verdicts → all approved → R5 update INDEX + push origin main → cleanup check → final report
