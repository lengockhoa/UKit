# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C60 — ukit-memory W4 (JSON branch: M04-J1 + M04-01). G3 verdict=json → SQLite EXP skipped. Queued remainder: ukit-memory W5–W6, decision-first-runtime G1–G7.

Wave map: W1 = TASK-001 + TASK-002 (parallel) · W2 = TASK-003 + TASK-004 (parallel) · W3 = TASK-005 + TASK-006 (parallel).

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | Migration mapping separation (M04-01) | P0 | L | pending_review | - | - | tasks/TASK-001.md |
|TASK-002 | Guarded RMW completion + generation monotonicity | P0 | L | pending_review | - | - | tasks/TASK-002.md |
|TASK-003 | Bounded inverted index for retrieval | P0 | L | pending_review | - | - | tasks/TASK-003.md |
|TASK-004 | Safe backup/restore + corruption diagnostic | P0 | L | pending_review | - | - | tasks/TASK-004.md |
|TASK-005 | Policy/corpus correctness fix (G3 floor) | P0 | M | pending_review | - | - | tasks/TASK-005.md |
|TASK-006 | CLI wiring: backup/restore/doctor/migrate --dry-run | P0 | M | pending_review | - | - | tasks/TASK-006.md |
|TASK-C59 | C59 ukit-memory W3 — 6/6 done, archived | - | - | done | - | devin/swe-2 | archive/cycle-59/ |

Updated: 2026-09-25 (C60 planned — 6 tasks ready, 3 waves)
