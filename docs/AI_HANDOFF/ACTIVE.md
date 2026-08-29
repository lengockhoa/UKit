# ACTIVE

Cycle: `C9`   Date: 2026-08-29   Base: `main`
Goal: Stop omp sessions from going idle mid-task with no output — either the session runs to completion, or the last thing it emits says what is unfinished.
Tasks: 5 total
Status: planning_done — plan FINAL, ready for P3 commit then executor

Plan review: 2 independent rounds (loop cap reached). Round 1 blocker (`markNotified` missing on
`runSessionStop`) and round 2 blocker (same hole on the `--evaluate-stop` CLI caller) are both
closed; round 2's findings were applied directly without a third review, recorded in PLAN.md
`## Plan Review Log` → `Round 3 — findings applied without re-review`.

Root causes found (PLAN.md §1): `map-impact` missing from the completion gate's `IMPLEMENT_MODES`;
the continuation cap stopping the omp loop with only a `pi.logger.warn`; post-compact resume
delivered only to `nextTurn` while every UKit→omp message is `display: false`.

<!-- Snapshot only. Rules in RULES.md. Tasks in tasks/. Plan in PLAN.md. Wave structure is inferred from each task's Dependencies field, not stored here. -->
