# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C57 — ukit-memory W1 (identity, eligibility, typed loader, policy parity, callsite fixes). Read-path only; no write-path changes.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | Host-owned project identity resolver (M01-01) — wave 1 | P0 | M | pending_review | - | - | tasks/TASK-001.md |
|TASK-002 | Pure eligibility policy module (M01-02) — wave 1 | P0 | M | pending_review | - | - | tasks/TASK-002.md |
|TASK-003 | Typed loader result states (M01-03) — wave 2 | P0 | M | pending_review | - | - | tasks/TASK-003.md |
|TASK-004 | Policy wiring: retrieval.js + memory-policy.mjs mirror (M01-04) — wave 3 | P0 | L | pending_review | - | - | tasks/TASK-004.md |
|TASK-005 | Callsite fixes: CLI + route-task + reinject (M01-05) — wave 3 | P0 | L | pending_review | - | - | tasks/TASK-005.md |

Wave map: W1 {001, 002} → W2 {003} → W3 {004} → W4 {005} (005 depends on 004 — sequential). Same-wave file sets disjoint; ≤2 parallel.
Dependencies: 003→(none, but 004 needs it); 004→{002,003}; 005→{001,004}.

Updated: 2026-09-25 (C57 planned — 5 tasks ready)
