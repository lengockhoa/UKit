Command: handoff-fullstack
Goal: Stop omp sessions from going idle mid-task with no output — run to completion, or say what is unfinished before stopping.
Base: main
Phase: I3 — wave 3
Cursor: Plan committed 6baea3c. Wave 1 (TASK-001/002/003) all PASS, committed ebc8541. Wave 2 (TASK-004) PASS, committed 89798ee. All waves so far: worktrees+branches cleaned, verified via git worktree list. Starting wave 3 = TASK-005 (final task, no deps).
Next: worktree .worktrees/task-005 → dispatch feature-implementer → copy back → verify → commit wave 3 → I4 consolidate (INDEX update) → Phase 4 review (R1-R5, code-reviewer per pending_review task, reviewer model must differ from executor claude-sonnet-5) → R5 push once → final report. User should /compact only at the very end per pipeline rule.
