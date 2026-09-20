# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C36 — omp native 3-layer roles (smol/default/slow) steering · last completed: C35 (see `archive/cycle-35/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | omp config surface: native modelRoles + agent frontmatter + surface tests | high | M | pending_review | - | - | tasks/TASK-001.md |
| TASK-002 | modelTiers.ompRole schema in all 3 config sources + mirror test | high | S | pending_review | - | - | tasks/TASK-002.md |
| TASK-003 | mergeOmpConfig: per-key modelRoles union + addedModelRoleKeys | high | M | pending_review | - | - | tasks/TASK-003.md |
| TASK-004 | docs/commands/instructions sweep to native omp roles | medium | M | pending_review | - | - | tasks/TASK-004.md |
| TASK-005 | release 2.7.1: version bump, CHANGELOG, WORKLOG, npm dry-run | medium | S | pending_review | - | - | tasks/TASK-005.md |

Waves: W1 = TASK-001 ∥ TASK-002 ∥ TASK-003 (disjoint file sets) · W2 = TASK-004 (dep: T1) · W3 = TASK-005 (dep: T1-T4)

Updated: 2026-09-20 (C36 planned — 5 tasks ready, waves W1/W2/W3)
