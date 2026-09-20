# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C37 — Remove OpenCode support entirely; detection steers to removal (base: main)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Core removal: adapters/selectItems/manifest/runtimeConfig/CLI help | P1 | M | approved | - | claude-opus-4-8 | tasks/TASK-001.md |
| TASK-002 | Detection-steer: opencodeSteer + status/doctor/install rewiring | P1 | M | approved_minor | claude-opus-4-6 | - | tasks/TASK-002.md |
| TASK-003 | Templates+docs+fixtures sweep + live resync | P1 | M | approved | - | claude-opus-4-8 | tasks/TASK-003.md |
| TASK-004 | Final test sweep + release 2.7.2 + npm publish | P1 | M | approved_minor | - | claude-opus-4-8 | tasks/TASK-004.md |

Waves: W1=T001 · W2=T002 · W3=T003 · W4=T004 (sequential — consistency tests make parallel manifest/src edits flaky)

Updated: 2026-09-20 (C37 planned — 4 tasks ready; SPEC + PLAN written)
