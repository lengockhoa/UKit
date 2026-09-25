# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C66 — decision-first-runtime G4 (DR-06 VM vertical slice, omp-scoped).
Wave map: W1 = TASK-001 ∥ TASK-002 · W2 = TASK-003 (after W1) + TASK-004 (parallel-safe).

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|G4 VM: IR v1 plan compiler|P1|M|pending_review|-|devin/swe-2|tasks/TASK-001.md|
|TASK-002|G4 VM: event-driven engine — durable cursor + idempotent consume|P1|L|pending_review|-|devin/swe-2|tasks/TASK-002.md|
|TASK-003|G4 VM: crash/fault-injection pass|P2|M|pending_review|-|devin/swe-2|tasks/TASK-003.md|
|TASK-004|`decisionRuntime.vm` flag: off default + parity|P2|S|pending_review|-|devin/swe-2|tasks/TASK-004.md|
|TASK-C65|C65 decision-first-runtime G3 — 4/4 done, archived|-|-|done|-|devin/swe-2|archive/cycle-65/|

Updated: 2026-09-25 (C66 planned — 4 tasks ready)
