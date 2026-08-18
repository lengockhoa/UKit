Command: handoff-implement
Goal: Execute Cycle 7 — worktree hook bypass, provisioner, test-selection policy, parallel bench, orchestration wiring (TASK-001..005)
Base: main
Phase: 3
Cursor: wave 1 done (commit dd1abff) — TASK-001/002/003 pending_review; TASK-004 blocked on environment, not code
Next: wave 2 (TASK-005) is HELD — its dependency TASK-004 has no measured `recommended` yet. When the box is quiet (1-min load < 2.0, no vitest), run the measurement command recorded in TASK-004's "Orchestrator Note", paste the table + `recommended` there, flip TASK-004 to pending_review, then re-run /ukit:handoff-implement to execute TASK-005 as wave 2.

Blocked detail: quiet-box gate failed 3/3 retries (loads 4.40 / 5.91 / 4.65; vitest clean each time; no handoff agent live — source is chronic desktop load: CloudMounter ~73% CPU, PyCharm, VS Code, Termius). Harness + 10/10 stub tests are green; only the once-only real measurement is withheld so it is not burned on a run the task's own gate (loadAvgStart[0] < 2.0) would invalidate.

2026-08-17 11:58 update: continuation re-tried the gate twice more (loads 4.27→2.71 then 2.46–3.81 oscillating). CloudMounter was stopped by the human (load 6→~3); residual load = Brave + Termius + WindowServer + this orchestrator session. Auto-retry scheduled in-session at 11:58: gate met → run measurement + wave 2; gate unmet → report and stop.
