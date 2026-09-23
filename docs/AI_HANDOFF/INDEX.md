# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C52 — ship remaining pstack work (M04.1, M04.2, M05.2-rescope, M06.1, M06.2, M07 UNIC Decision Agent)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
| TASK-001 | Runtime config foundations (decisionPlane/continuity/learning/experiments) | P0 | M | approved_minor | - | devin/swe-2 | tasks/TASK-001.md |
| TASK-002 | M07 decision protocol + state packet + typed client | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-002.md |
| TASK-003 | M07 registry + atomic preflight + lease/cache-epoch | P0 | L | approved_minor | devin/swe-2 | - | tasks/TASK-003.md |
| TASK-004 | M07 source wiring: shadow evaluator + coverage guard | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-004.md |
| TASK-005 | M07 installed mirror: unic-decision CLI + route-task hook | P0 | L | changes_requested | - | devin/swe-2 | tasks/TASK-005.md |
| TASK-006 | M04.1 resumable-run record (C10) + validation + freshness | P1 | L | approved_minor | devin/swe-2 | - | tasks/TASK-006.md |
| TASK-007 | M04.1 wiring: ledger event + route-task emit + reinject resume | P1 | L | approved_minor | - | devin/swe-2 | tasks/TASK-007.md |
| TASK-008 | M04.2 learning candidates (observation→scoped candidate) | P1 | M | approved_minor | - | devin/swe-2 | tasks/TASK-008.md |
| TASK-009 | M04.2 delta overlays (validate/apply/conflict/rollback) | P1 | M | approved_minor | - | devin/swe-2 | tasks/TASK-009.md |
| TASK-010 | M05.2-rescope: conformance matrix + promotion evidence | P2 | M | approved_minor | devin/swe-2 | - | tasks/TASK-010.md |
| TASK-011 | M06.1 deliberation experiments (Arena/Swarm/judge) | P2 | L | approved_minor | devin/swe-2 | - | tasks/TASK-011.md |
| TASK-012 | M06.2 dynamic workflow + program orchestration experiment | P2 | L | approved_minor | devin/swe-2 | - | tasks/TASK-012.md |

Updated: 2026-09-24 (C52 waves complete — 12/12 tasks PASS, awaiting review)
