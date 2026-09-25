# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C63 — decision-first-runtime G1 (DR-02 event/operation contract, omp-scoped per G0 verdict). Contract-first: semantics + validation + tests, no live runtime. `off` default.

Wave map: W1 = TASK-001 ∥ TASK-002 · W2 = TASK-003 ∥ TASK-004 (W2 depends on W1 interfaces).

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|Contract validator: states/transitions/envelope/permission/retry|P0|L|pending_review|-|devin/swe-2|tasks/TASK-001.md|
|TASK-002|Contract test matrix (RED→GREEN)|P0|M|pending_review|-|devin/swe-2|tasks/TASK-002.md|
|TASK-003|JSONL journal + guarded state + migration prototype + crash windows|P0|L|pending_review|-|devin/swe-2|tasks/TASK-003.md|
|TASK-004|Flag wiring off default + no-op parity + ADR finalization|P1|S|pending_review|-|devin/swe-2|tasks/TASK-004.md|

Updated: 2026-09-25 (C63 planned, Phase P2.5)
