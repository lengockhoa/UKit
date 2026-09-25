# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C72 — data-foundation W2 G2 (DF-04/05 recorder + durability). C71 archived to archive/cycle-71/. Queued remainder: data-foundation W3–W6 (DF-06..13).

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|Observer adapter seam + measured overhead benchmark|P0|L|pending_review|-|devin/swe-2|tasks/TASK-001.md|
|TASK-002|Real fault injection: SIGKILL mid-write, unwritable root, backpressure|P0|L|pending_review|-|devin/swe-2|tasks/TASK-002.md|
|TASK-003|Durability contract doc + capability-honesty consistency test|P1|M|pending_review|-|devin/swe-2|tasks/TASK-003.md|

Waves: W1 = TASK-001 ∥ TASK-002 (disjoint ownership); W2 = TASK-003 (depends on TASK-002).

Updated: 2026-09-25 (C72 planned — P2.5)
