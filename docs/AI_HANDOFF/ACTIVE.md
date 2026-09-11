# ACTIVE

Cycle: C12   Date: 2026-09-12   Base: main
Goal: Make long handoff tasks lossless and self-cutting — a planner-side budget validator that turns `needs_breakdown` into measured data, an executor milestone protocol (timestamped `## Progress` + worktree milestone commits, resume from last green), and a wall-clock watchdog hook whose hard budget auto-splits the task and continues the cycle (`handoff.taskBudgets.hardPolicy: "split"`, default).
Tasks: 3 total
Status: done — C12 shipped (3/3 tasks, 2 auto-fix rounds, pushed)

Origin: `docs/AI_HANDOFF/PROPOSAL-C12-long-task-resilience.md` (approved) + P0 answers recorded
verbatim in PLAN §1 ("Chạy luôn"; "Tự cắt + chạy tiếp" — overrides the proposal's pause default).

Waves (inferred from Dependencies): 1 = TASK-014 + TASK-015 + TASK-016 (all `none`; file-disjoint —
ownership table in INDEX.md Cycle 12; `handoff.maxParallelAgents=2` → third starts on first completion).

<!-- Snapshot only. Rules in RULES.md. Tasks in tasks/. Plan in PLAN.md. Wave structure is inferred from each task's Dependencies field, not stored here. -->
