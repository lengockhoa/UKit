Command: handoff-fullstack
Goal: Ship C12 — long-task decomposition + anti-hang resilience per docs/AI_HANDOFF/PROPOSAL-C12-long-task-resilience.md: task-budget validator (needs_breakdown as data), executor milestone protocol (## Progress + worktree milestone commits + scope-drift rule), wall-clock watchdog hook with hardPolicy=split per user decision.
Base: main
Phase: P2
Cursor: P1 done — C11 closed 3/3, next task number TASK-014, no open cycles. P0 verbatim: (1) "Chạy luôn (Recommended)" run C12 now; (2) hard budget = "Tự cắt + chạy tiếp" auto-split+continue (config handoff.taskBudgets.hardPolicy default "split", "pause" selectable; overrides proposal §5 rejection line). Budget defaults approved as-is: S(8/15) M(15/30) L(25/45), milestoneIntervalMin=5. Milestone-in-worktree contract change approved
Next: handoff-planner writes PLAN.md + TASK-014/015/016 → P2.5 plan review → P3 commit
