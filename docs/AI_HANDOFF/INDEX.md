# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C33 — Lane A: AI freezes mid-task (stalls, YOLO prompts, silent API waits)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Reduce omp/opencode approval-prompt surface under YOLO | high | S | approved_minor | - | - | tasks/TASK-001.md |
| TASK-002 | omp bridge: `ask` verdicts must not dead-end silently | high | M | approved | - | - | tasks/TASK-002.md |
| TASK-003 | Salvage verdicts from truncated hook payloads | high | M | approved | - | - | tasks/TASK-003.md |
| TASK-004 | Ship wait/error/one-tool-call guidance in templates | med | S | approved_minor | - | - | tasks/TASK-004.md |
| TASK-005 | Failure-surface audit → AI_FREEZE_AUDIT.md | med | M | approved | - | - | tasks/TASK-005.md |

Waves: W1 = TASK-001..004 (no shared target files) · W2 = TASK-005 (deps: all).

Lane B (parallel session, perf review — committed 4b843f8d; runs under its own
plan; do not implement from THIS spec):

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-233 | Performance audit + machine-readable findings | P0 | M | pending_review | - | - | tasks/TASK-233.md |
| TASK-234 | Consolidate settings.json hook groups via hook-chain-runner | P0 | L | pending_review | - | - | tasks/TASK-234.md |
| TASK-235 | project-important.sh fast path (1.5s p95 tail) | P1 | M | pending_review | - | - | tasks/TASK-235.md |
| TASK-236 | Final report + regression verification | P0 | M | ready | - | - | tasks/TASK-236.md |

Lane-B waves: W1 = TASK-233 + TASK-235 (disjoint) · W2 = TASK-234 (waits lane-A
TASK-003 — shared .claude/hooks/*.sh) · W3 = TASK-236.

Cycle: C34 — omp approval prompts persist under user bypass/yolo (approvalMode pin)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-006 | omp approvalMode: repo=yolo, template omits key | high | S | pending_review | - | - | tasks/TASK-006.md |
| TASK-007 | C34 audit rows + freeze-audit regex widen | med | S | pending_review | - | - | tasks/TASK-007.md |

C34 waves: W1 = TASK-006 · W2 = TASK-007 (dep: TASK-006 — audit cites its
files/tests as evidence).

Updated: 2026-09-20 (C34 created: TASK-006/007 ready; lane-A C33 archived; lane-B untouched)
