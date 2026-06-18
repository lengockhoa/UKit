# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Add modelTier to contracts + modelTiers resolver map (config) | high | M | done | claude-code | claude-opus-4-8 | tasks/TASK-001.md |
| TASK-002 | Add escalation config block + document 3-tier routing in CLAUDE.md | high | S | done | claude-code | claude-opus-4-8 | tasks/TASK-002.md |
| TASK-003 | Emit modelTier from route-task.mjs based on selected contract | high | M | done | claude-code | claude-opus-4-8 | tasks/TASK-003.md |

Dependencies: TASK-002 → depends on TASK-001 (shared config.json + shared test file). TASK-003 independent.

Wave structure (inferred from Dependencies):
- Wave 1: TASK-001, TASK-003 (parallel, no shared file)
- Wave 2: TASK-002 (after TASK-001)

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 (C2) | Tighten thresholds + cumulative session pressure (source) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C2) | Mirror threshold logic into runtime hook (parity) | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C2) | Ship tightened compact defaults in config | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-004 (C2) | Bump version to 1.6.0 | medium | S | done | claude-code | claude-opus-4-8 | — |

Updated: 2026-06-18
