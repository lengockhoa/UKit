# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C62 — ukit-memory W6 (final wave): rollout flags, e2e matrix, security review, canary + kill switch, release prep. Base `main` @ `b466d2bd`, UKit 3.0.8.

Wave map (≤2 parallel, disjoint file ownership):
- Wave 1: TASK-001 (flags, src+mirrors) ∥ TASK-002 (e2e matrix, tests only)
- Wave 2: TASK-003 (security review) ∥ TASK-004 (canary + kill switch + G6) — both need TASK-001
- Wave 3: TASK-005 (release prep, no publish) — needs TASK-003 + TASK-004

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | memoryV2 rollout flags: stages, canary opt-in, kill switch, shadow receipts, mirror | P0 | L | pending_review | - | - | tasks/TASK-001.md |
|TASK-002 | e2e matrix: install/update/uninstall, corrupt DB, concurrent write, invalidation, offline, hook budget | P0 | L | pending_review | - | - | tasks/TASK-002.md |
|TASK-003 | security/privacy review: injection, symlink, raw logs, negative retrieval, export boundary, purge proof | P0 | M | pending_review | - | - | tasks/TASK-003.md |
|TASK-004 | canary delta review + kill-switch drill + G6 verdict | P0 | M | pending_review | - | - | tasks/TASK-004.md |
|TASK-005 | release prep: changelog draft, version-bump readiness, verify/pack evidence (NO publish) | P0 | S | pending_review | - | - | tasks/TASK-005.md |

Updated: 2026-09-25 (C62 planned — Phase P2.5)
