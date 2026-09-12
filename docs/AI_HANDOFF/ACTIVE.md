# ACTIVE

Cycle: C15   Date: 2026-09-13   Base: main
Goal: Close the whole silent-stop class ("vẫn còn bị lỗi đứng im") — every routed stop ends in block-with-reason (bounded by the continuation cap / visible blocker), a loud release, or silent success (evidence satisfied), across the Claude Code ledger CLI, the bash wrappers, and the omp bridge — and cut release 2.3.20, completing the silent-stop release class on top of the already-published 2.3.19 (npm latest = 2.3.19, published 2026-09-13).
Tasks: 4 total
Status: planning_done — ready for executor

Origin: user report — sessions still idle mid-task whenever used (VSCode + Claude Code
extension; EPortal project lives on a DIFFERENT Mac on a stale UKit 2.3.0 install, which
predates the completion-gate line entirely). 2.3.19 reached npm today (2026-09-13) with the C14
valve removal; C15 closes the remaining class. P0
decisions (binding): real `npm publish` = orchestrator R5 only, after review approval (Release
Policy: same-cycle publish, never ask — repo-only policy, templates deliberately clean; npm and
git must always hold the same latest version); implementers run `npm publish --dry-run` only;
never touch EPortal or anything outside this repo — user runs `ukit update` on the other Mac
after publish.

Waves (inferred from Dependencies): 1 = TASK-022 + TASK-023 + TASK-024 (all `none`,
file-disjoint; maxParallelAgents=2) · 2 = TASK-025 (release record, depends on all three).

<!-- Snapshot only. Rules in RULES.md. Tasks in tasks/. Plan in PLAN.md. Wave structure is inferred from each task's Dependencies field, not stored here. -->
