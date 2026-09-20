# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: 41 — omp permission posture parity (goal: routine auto-allow, destructive-only gates)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Narrow generic `rm -rf` static deny to hard-deny set | high | M | done | - | claude-opus-4-6 (unic-smart) | `tasks/TASK-001.md` |
| TASK-002 | ompConfigMerge: coerce preserved `prompt` patterns → `allow` | high | S | done | - | claude-opus-4-6 (unic-smart) | `tasks/TASK-002.md` |
| TASK-003 | permissionDoctor: approvalMode pin-check + coercion audit | med | M | done | - | claude-opus-4-6 (unic-smart) | `tasks/TASK-003.md` |
| TASK-004 | c41 posture invariant suite + prompt-source audit | med | M | done | - | claude-opus-4-6 (unic-smart) | `tasks/TASK-004.md` |

Waves: wave 1 = TASK-001 + TASK-002 · wave 2 = TASK-003 + TASK-004

Updated: 2026-09-20 (C41 complete — 4 tasks done, all approved first round, shipped 2.7.6)
