# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C69 — decision-first-runtime G7 (DR-10 replay/operational delivery, final). C68 archived to archive/cycle-68/.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|G7 explainable trace/replay viewer (diagnostics.js)|P1|M|pending_review|-|-|tasks/TASK-001.md|
|TASK-002|G7 privacy-sanitized runtime support bundle (runtimeSupport.js)|P1|M|pending_review|-|-|tasks/TASK-002.md|
|TASK-003|G7 flag wiring decisionRuntime.diagnostics + replay-limits doc|P1|M|pending_review|-|-|tasks/TASK-003.md|
|TASK-004|G7 install/update verification + release readiness (evidence-only)|P1|S|pending_review|-|-|tasks/TASK-004.md|

Wave map: W1 = TASK-001 + TASK-002 (disjoint new modules) · W2 = TASK-003 + TASK-004 (deps: 003←001+002, 004←001+002+003).

Updated: 2026-09-25 (C69 planned, 4 tasks ready)
