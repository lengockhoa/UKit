# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C77 — C18 proposal queue offline slice (8 benchmark fixtures + verified host adapters + contamination sentinel + packaging check + gated-items inventory). Spec: `docs/AI_HANDOFF/SPEC.md`; Plan: `docs/AI_HANDOFF/PLAN.md`.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|Fixtures batch A — F10 negative control, F05 root cause, F12 test quality|P0|L|pending_review|-|devin/swe-2|tasks/TASK-001.md|
|TASK-002|Fixtures batch B — F07 config migration, F08 concurrent writers|P1|M|pending_review|-|devin/swe-2|tasks/TASK-002.md|
|TASK-003|Fixtures batch C — F02 stdlib URL, F03 command option, F04 installed formatter|P1|M|pending_review|-|devin/swe-2|tasks/TASK-003.md|
|TASK-004|Verified adapters + contamination sentinel + packaging check + gated-items doc|P1|M|pending_review|-|devin/swe-2|tasks/TASK-004.md|

Wave plan: W1 = TASK-001 ∥ TASK-002 (TASK-003 queued, disjoint dirs); W2 = TASK-004 (after W1).

Updated: 2026-09-25 (C77 planned, ready for execution)
