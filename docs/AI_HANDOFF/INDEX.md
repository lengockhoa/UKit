# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C83 — pstack-mechanisms→UKit advisor study + playbook-catalog expansion (docs/research only)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | Ground-truth audit: call-path trace + module status | - | L | approved_minor | omp:task Exec001-4 | devin/swe-2 | tasks/TASK-001.md |
|TASK-002 | Live telemetry / storage measurement re-run | - | S | pending_review | omp:task Exec002-4 | - | tasks/TASK-002.md |
|TASK-003 | Gap analysis: 13 mechanisms vs audited state | - | L | pending_review | omp:task Exec003-4 | - | tasks/TASK-003.md |
|TASK-004 | Playbook architecture spec (15 work groups) | - | L | changes_requested | omp:task Exec004-4 | devin/swe-2 | tasks/TASK-004.md |
|TASK-005 | Playbook task backlog (10-field format) | - | M | approved | omp:task Exec005-3 | devin/swe-2 | tasks/TASK-005.md |
|TASK-006 | Eval matrix + routing/behavior fixtures | - | M | approved_minor | omp:task Exec006-3 | devin/swe-2 | tasks/TASK-006.md |
|TASK-007 | Playbook roadmap (6 phases) | - | M | changes_requested | omp:task Exec007-3 | devin/swe-2 | tasks/TASK-007.md |
|TASK-008 | Advisor report + risks register + STATUS.md pointer | - | M | approved_minor | omp:task Exec008-3 | devin/swe-2 | tasks/TASK-008.md |
|TASK-009 | pstack playbook census (23 playbooks) | - | L | approved_minor | omp:task Exec009-3 | devin/swe-2 | tasks/TASK-009.md |
|TASK-010 | Playbook drafts (15 work groups, file-ready) | - | L | approved_minor | omp:task Exec010-3 | devin/swe-2 | tasks/TASK-010.md |
|TASK-011 | Integration matrix (playbook × engine × edge) | - | M | approved_minor | omp:task Exec011-3 | devin/swe-2 | tasks/TASK-011.md |

Dependency graph: {001 ‖ 002} → {003 ‖ 009} → 004 → {005 ‖ 010} → {006 ‖ 011} → 007 → 008
Waves: w1 {001,002} · w2 {003,009} · w3 {004} · w4 {005,010} · w5 {006,011} · w6 {007} · w7 {008}

Round 2 (2026-09-27): owner brief expanded scope to 15-work-group playbook catalog; added
TASK-009/010/011; restructured 003-008; TASK-001/002 unchanged (executors running in worktrees).

Updated: 2026-09-27
