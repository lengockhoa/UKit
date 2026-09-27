Command: handoff-fullstack
Goal: Implement the C83 playbook backlog — phase 1 (route↔outcome join fix + registry) then phase 2 vertical slice (small-feature, bug-fix, investigation live on 3 engines); product code allowed.
Base: main
Phase: I3
Cursor: plan committed addbfb34; wave 1 = TASK-001 (Codex probes) ‖ TASK-002 (audit schema+ring) ‖ TASK-003 (live emit)
Next: create worktrees task-001/002/003, spawn feature-implementer per task, copy-back, commit wave 1
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
