# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-007..008 (C6) | vision gate false-positive deadlock (`unicMode` detection + router remedy) | high | M | done | claude-code | claude-opus-5 | archive/cycle-6/ |
| TASK-001..006 (C5) | core install/uninstall pipeline correctness audit | high/medium/low | S/M | done | - | claude-opus-5 / claude-sonnet-5 | archive/cycle-5/ |
| TASK-001..010 (C4) | `unic-vision` enforced image lane + UNIC 4-model orchestration (10 tasks) | high | — | done | claude-code | claude-opus-5 | archive/cycle-4/ |
| TASK-001 (C3) | Add modelTier to contracts + modelTiers resolver map (config) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C3) | Add escalation config block + document 3-tier routing in CLAUDE.md | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C3) | Emit modelTier from route-task.mjs based on selected contract | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-001 (C2) | Tighten thresholds + cumulative session pressure (source) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C2) | Mirror threshold logic into runtime hook (parity) | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C2) | Ship tightened compact defaults in config | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-004 (C2) | Bump version to 1.6.0 | medium | S | done | claude-code | claude-opus-4-8 | — |

Updated: 2026-08-10 (Clear Handoff run: Cycle 6 archived to `archive/cycle-6/`; Cycle 5 was already `done` and sitting unarchived past the 80-line task-file budget, archived to `archive/cycle-5/` in the same pass. `tasks/` now holds only `_TEMPLATE.md`. No active cycle.)
