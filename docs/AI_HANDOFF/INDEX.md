# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C68 — decision-first-runtime G6 (DR-09 selective optimization, omp-scoped). C67 archived to archive/cycle-67/.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | G6 caller-wait promotion profile (selectWaitPolicy) | P2 | M | pending_review | - | - | tasks/TASK-001.md |
|TASK-002 | G6 resource policy (selectResourcePolicy) | P2 | M | pending_review | - | - | tasks/TASK-002.md |
|TASK-003 | G6 flag wiring + safe integration fallback | P2 | M | pending_review | - | - | tasks/TASK-003.md |
|TASK-004 | G6 paired A/B evaluation gate (pass-or-rollback) | P2 | M | pending_review | - | - | tasks/TASK-004.md |

Wave map: W1 = TASK-001 ∥ TASK-002 · W2 = TASK-003 ∥ TASK-004 (W2 depends on W1).
Queued remainder after C68: decision-first-runtime G7 (DR-10 replay/operational delivery).

Updated: 2026-09-25 (C68 planned)
