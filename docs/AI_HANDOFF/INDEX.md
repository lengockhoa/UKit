# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Tighten thresholds + cumulative session pressure (source) | high | M | done | claude-code | claude-opus-4-8 | tasks/TASK-001.md |
| TASK-002 | Mirror threshold logic into runtime hook (parity) | high | S | done | claude-code | claude-opus-4-8 | tasks/TASK-002.md |
| TASK-003 | Ship tightened compact defaults in config | high | S | done | claude-code | claude-opus-4-8 | tasks/TASK-003.md |
| TASK-004 | Bump version to 1.6.0 | medium | S | done | claude-code | claude-opus-4-8 | tasks/TASK-004.md |

Dependencies: TASK-001 → TASK-002, TASK-001 → TASK-003. TASK-004 independent.

Updated: 2026-06-10
