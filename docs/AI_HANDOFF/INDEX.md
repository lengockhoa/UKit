# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C45 — Token & latency diet (output budget, prompt diet, retry cap, stall resilience, memory honesty)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Output-compression budget + skip-small fast path | high | M | changes_requested | - | devin/swe-2 | tasks/TASK-001.md |
| TASK-002 | omp session_stop → session-episode wiring | high | S | approved | - | devin/swe-2 | tasks/TASK-002.md |
| TASK-003 | Hook deadline audit + missing watchdogs | med | M | approved_minor | - | devin/swe-2 | tasks/TASK-003.md |
| TASK-004 | Memory flag cleanup (autoCapture, maxInjectionTokens clamp) | med | S | approved | - | devin/swe-2 | tasks/TASK-004.md |
| TASK-005 | System-prompt diet + retry rule + re-render | high | M | pending_review | - | devin/swe-2 | tasks/TASK-005.md |

Dependencies: TASK-004 → TASK-001 (shared runtimeConfig.js/config.json). All others independent.
Wave 1: TASK-001, TASK-002, TASK-003, TASK-005 · Wave 2: TASK-004

Updated: 2026-09-22 (C45 planned — 5 tasks ready)
