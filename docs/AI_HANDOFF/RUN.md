Command: handoff-fullstack
Goal: Implement playbook backlog phases 5-6 — BL-027..BL-033 (autonomous-run, architecture-decision, migration, release, Agent-VM promotion, release-cluster design, prototype); product code allowed.
Base: main
Phase: review
Cursor: all waves merged — 7/7 tasks pending_review; 16 builtin playbooks on main
Next: code-reviewer batches (2/agent) → fix round → finalize/archive
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 1/2
