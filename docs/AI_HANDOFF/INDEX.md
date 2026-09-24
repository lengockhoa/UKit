# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C53 — full source audit + defect fixes + release 3.0.4 (planning done 2026-09-24)
Previous: C52 — archived to archive/cycle-52/ (all tasks done)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | Audit: CLI entry + commands | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-001.md |
|TASK-002 | Audit: core lifecycle (install/update/uninstall/plan/paths/config) | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-002.md |
|TASK-003 | Audit: core hooks/policy/doctor/security | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-003.md |
|TASK-004 | Audit: core handoff/contracts/compact/experiments | P0 | L | approved_minor | devin/swe-2 | - | tasks/TASK-004.md |
|TASK-005 | Audit: core codeintel + output + token | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-005.md |
|TASK-006 | Audit: core memory subsystem | P0 | L | changes_requested | - | devin/swe-2 | tasks/TASK-006.md |
|TASK-007 | Audit: index + routing subsystem | P0 | L | critical_block | - | devin/swe-2 | tasks/TASK-007.md |
|TASK-008 | Audit: decision plane | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-008.md |
|TASK-009 | Audit: diagnostics/render/skill/learning/stack/context/bug | P1 | L | approved_minor | - | devin/swe-2 | tasks/TASK-009.md |
|TASK-010 | Audit: scripts toolchain | P1 | L | approved_minor | devin/swe-2 | - | tasks/TASK-010.md |
|TASK-011 | Audit: shipped hooks (template_project/.claude/hooks) | P0 | L | critical_block | - | devin/swe-2 | tasks/TASK-011.md |
|TASK-012 | Audit: installed mirror + omp/codex payload | P0 | L | critical_block | devin/swe-2 | - | tasks/TASK-012.md |
|TASK-013 | Audit: template payload + manifests + docs drift | P1 | L | critical_block | - | devin/swe-2 | tasks/TASK-013.md |
|TASK-014 | Audit: test suite health | P1 | L | approved_minor | - | devin/swe-2 | tasks/TASK-014.md |
|TASK-015 | Release 3.0.4: bump + CHANGELOG + tag + GitHub Release + npm publish | P0 | M | critical_block | - | devin/swe-2 | tasks/TASK-015.md |

Updated: 2026-09-24 (C53 planned — 14 audit tasks wave 1, TASK-015 wave 2 depends on all)
