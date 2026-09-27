Command: handoff-fullstack
Goal: Implement playbook backlog phase 3 — BL-013..BL-018 (session-history extractor, verification map, review decision policy, adaptive cross-check, decision-plane shadow, fix-loop escalation); product code allowed.
Base: main
Phase: implement
Cursor: wave 1 merged (013 e37f0333→274ceb89, 014 454e3d7d→a3f032ab, docs 3994e935); mirrors synced 269 targets
Next: wave 2 — TASK-C85-015 + TASK-C85-017 in worktrees; merge; then w3={016}, w4={018}
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
