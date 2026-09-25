# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C64 — decision-first-runtime G2 (DR-03,04 owned supervisor, omp-scoped). W1 = TASK-001+002 (parallel); W2 = TASK-003+004 (parallel, depends W1). Queued remainder: decision-first-runtime G3–G7.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | Bounded output artifact writer (caps, hashes, ENOSPC) | P0 | M | pending_review | - | - | tasks/TASK-001.md |
|TASK-002 | Liveness/progress observation classifier | P0 | S | pending_review | - | - | tasks/TASK-002.md |
|TASK-003 | Owned-process supervisor: spawn, lifecycle, cancel, kill switch | P0 | L | pending_review | - | - | tasks/TASK-003.md |
|TASK-004 | Restart reconciliation, fencing, flag wiring, crash windows | P0 | L | pending_review | - | - | tasks/TASK-004.md |
|TASK-C63 | C63 decision-first-runtime G1 — 4/4 tasks done, archived | - | - | done | - | devin/swe-2 | archive/cycle-63/ |

Updated: 2026-09-25 (C64 planning complete, tasks ready)
