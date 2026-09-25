# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C65 — decision-first-runtime G3 (DR-05 decision scheduling), omp-scoped.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|Deterministic runtime event pre-filter (runtimeFilter.js)|P1|M|pending_review|-|-|tasks/TASK-001.md|
|TASK-002|Bounded priority scheduler + burst coalescing (runtimeScheduler.js)|P1|M|pending_review|-|-|tasks/TASK-002.md|
|TASK-003|Registered semantic decisions + fallback + scheduler flag (runtimeDecide.js)|P1|M|pending_review|-|-|tasks/TASK-003.md|
|TASK-004|Gateway cost/latency measurement evidence|P2|S|pending_review|-|-|tasks/TASK-004.md|

Wave map: W1 = TASK-001 ∥ TASK-002 · W2 = TASK-003 ∥ TASK-004 (W2 needs only
frozen SPEC §4 shape; both waves internally parallel).

Updated: 2026-09-25 (C65 planned — G4–G7 remain queued)
