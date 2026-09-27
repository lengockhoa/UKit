Command: handoff-fullstack
Goal: Implement playbook backlog phase 3 — BL-013..BL-018 (session-history extractor, verification map, review decision policy, adaptive cross-check, decision-plane shadow, fix-loop escalation); product code allowed.
Base: main
Phase: implement
Cursor: plan reviewed (Issues Found → both fixed in task files); wave plan w1={013,014} w2={015,017} w3={016} w4={018}
Next: implement wave 1 — TASK-C85-013 + TASK-C85-014 in worktrees, then copy-back via diff main + git show
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
