Command: handoff-fullstack
Goal: Fix all findings in docs/AI_REPORT (B1-B3 bugs, C5/C7/C8 correctness, O1-O6 observability) then archive the reports.
Base: main
Phase: P2.5
Cursor: Round 1 plan review returned Issues Found (5 findings); all 5 applied (full-suite gate, FR-012 failClosed mechanism -> TASK-007 to wave 2, subset shape assertion, SPEC §11 file names, render --check command) + planner self-correction: tests/handoff/** is vitest-excluded so those suites now run via `node --test`
Next: PlanReview42R2 (round 2, final) verdict -> append to PLAN.md ## Plan Review Log; if Approved set PLAN_REVIEW in ## Planner Report, then P3 commit
QuietScans: 0/2
