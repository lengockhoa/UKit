Command: handoff-fullstack
Goal: Ship advisor-driven planning-only skill with automatic routing and handoff-create/fullstack integration across Claude Code, Codex and omp.
Base: main
Phase: R
Cursor: wave 4 committed. R1-R3/R5 reviews done (opus): 001/005 CHANGES-REQUESTED, 002/003/004/006 APPROVED-WITH-MINOR; brief-conformance 70%. Auto-fix round 1 running: FIX-A skill text (inline), FIX-B router (worktree task-fix-b), FIX-C guard (worktree task-fix-c)
Next: fix A/B/C -> copy back -> re-review (opus, changed areas + brief table) round<=2; review 007/008; full verify; commit; Phase F; ship 3.4.14. FIX-A: SKILL.md fullstack-compat clause, default-on research, haiku gatherer = general-purpose subagent model haiku, sonnet role, S:83 clarify. FIX-B: selectActiveSkills force-include advisor-plan on classifier hit (3 copies), classifier FP (co van / reference on implement orders), plan-any-task catalog patterns, dedupe double call; unic-decision honest deferral. FIX-C: guard patch-body paths, fd-numbered redirects, docs/matrix/SPEC wording, symlink alias, handoff-create Write-scope exceptions. NEVER run ukit install on main
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
