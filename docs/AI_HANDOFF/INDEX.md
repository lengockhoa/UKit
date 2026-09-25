# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: **C67** — decision-first-runtime G5 (DR-07/08 adapters/context/quality), omp-scoped.
Wave map: **W1** = TASK-001 (adapters.js) ∥ TASK-002 (context.js); **W2** = TASK-003 (completionGate.js) ∥ TASK-004 (qualityComparison.js + flags). Disjoint file ownership per PLAN §3.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | G5 semantic output adapters (generic + vitest) | P1 | M | pending_review | - | - | [tasks/TASK-001.md](tasks/TASK-001.md) |
|TASK-002 | G5 bounded runtime-context compiler | P1 | M | pending_review | - | - | [tasks/TASK-002.md](tasks/TASK-002.md) |
|TASK-003 | G5 deterministic completion-evidence evaluator | P0 | M | pending_review | - | - | [tasks/TASK-003.md](tasks/TASK-003.md) |
|TASK-004 | G5 shadow quality harness + flag wiring | P1 | M | pending_review | - | - | [tasks/TASK-004.md](tasks/TASK-004.md) |
|TASK-C66 | C66 decision-first-runtime G4 — 4/4 tasks done, archived | - | - | done | - | devin/swe-2 | archive/cycle-66/ |

Updated: 2026-09-25 (C67 planned, all tasks ready)
