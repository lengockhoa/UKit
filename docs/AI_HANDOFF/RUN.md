Command: handoff-fullstack
Goal: Find and fix the root cause of the recurring API error — gateway returns HTTP 200 with a JSON body that is not an Anthropic Message (888 bytes, request-id absent) after a streaming request died on StreamIdleTimeoutError (no stream events for ~300s) — and add durable guards so this error class stops recurring.
Base: main
Phase: P2.5
Cursor: P2 done — C11: TASK-011 (gateway resilience env), TASK-012 (doctor --gateway probe), TASK-013 (docs GATEWAY.md + release 2.3.16); all ready, deps none, wave 1 (batch 2). Planner report: no needs_breakdown
Next: code-reviewer plan review (loop cap check: Plan Review Log rounds=0 → review now); on Approved → P3 commit
