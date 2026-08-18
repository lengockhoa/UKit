# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## No active cycle

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001..005 (C7) | handoff wall-clock — worktree hook early-exit, provisioner, test-selection policy | high/medium | M/L | cleared (3 done, 1 blocked, 1 unrun) | claude-code | claude-opus-5 | archive/cycle-7/ |
| TASK-007..008 (C6) | vision gate false-positive deadlock (`unicMode` detection + router remedy) | high | M | done | claude-code | claude-opus-5 | archive/cycle-6/ |
| TASK-001..006 (C5) | core install/uninstall pipeline correctness audit | high/medium/low | S/M | done | - | claude-opus-5 / claude-sonnet-5 | archive/cycle-5/ |
| TASK-001..010 (C4) | `unic-vision` enforced image lane + UNIC 4-model orchestration (10 tasks) | high | — | done | claude-code | claude-opus-5 | pruned — see HISTORY.md |

Updated: 2026-08-18 (Clear Handoff run: Cycle 7 cleared before completion and archived to `archive/cycle-7/` with a SUMMARY of what shipped and what did not — TASK-001/002/003 done, reviewed and pushed; TASK-004 blocked on box load; TASK-005 never run. `archive/` was over its 3-cycle budget, so the oldest (`cycle-4`) was pruned and summarised into HISTORY.md. `tasks/` now holds only `_TEMPLATE.md`. No active cycle. No handoff worktrees or branches existed to remove.)
