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
| TASK-233 | Performance audit + machine-readable findings | P0 | M | approved_minor | - | unic-smart | tasks/TASK-233.md |
| TASK-234 | Consolidate settings.json hook groups via hook-chain-runner | P0 | L | approved_minor | - | unic-smart | tasks/TASK-234.md |
| TASK-235 | project-important.sh fast path (1.5s p95 tail) | P1 | M | approved_minor | - | unic-smart | tasks/TASK-235.md |
| TASK-236 | Final report + regression verification | P0 | M | approved_minor | - | unic-smart | tasks/TASK-236.md |

Lane-B waves: W1 = TASK-233 + TASK-235 (disjoint) · W2 = TASK-234 (waits lane-A
TASK-003 — shared .claude/hooks/*.sh) · W3 = TASK-236.

Cycle: C34 — omp approval prompts persist under user bypass/yolo (approvalMode pin)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-006 | omp approvalMode: repo=yolo, template omits key | high | S | done | - | - | tasks/TASK-006.md |
| TASK-007 | C34 audit rows + freeze-audit regex widen | med | S | done | - | - | tasks/TASK-007.md |

C34 waves: W1 = TASK-006 · W2 = TASK-007 (dep: TASK-006 — audit cites its
files/tests as evidence).

Cycle: C35 — OMP Fully Autonomous / Unattended Mode (permissionMode=yolo surface,
zero prompt policies, preserving migration, doctor checks, completion loop, release)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-008 | permissionMode source of truth + runtime validation | high | M | pending_review | - | - | tasks/TASK-008.md |
| TASK-009 | omp unattended approval map + manifest tests | high | M | pending_review | - | - | tasks/TASK-009.md |
| TASK-010 | preserving omp config migration (merge + diffPlan) | high | L | pending_review | - | - | tasks/TASK-010.md |
| TASK-011 | doctor unattended-mode checks | high | M | pending_review | - | - | tasks/TASK-011.md |
| TASK-012 | Unattended Completion Loop guidance in core.md | med | S | pending_review | - | - | tasks/TASK-012.md |
| TASK-013 | canonical-path containment for rm allowlist | med | M | pending_review | - | - | tasks/TASK-013.md |
| TASK-014 | C35 audit row + CHANGELOG + WORKLOG | med | S | pending_review | - | - | tasks/TASK-014.md |
| TASK-015 | version bump + npm publish | high | S | pending_review | - | - | tasks/TASK-015.md |

C35 waves: W1 = TASK-008, 009, 012, 013 (disjoint target files) ·
W2 = TASK-010 (dep 009), TASK-011 (dep 009) · W3 = TASK-014 (dep all impl) ·
W4 = TASK-015 (dep all + review). Same-wave file overlap: none —
008=config.json/runtimeConfig, 009=omp yml+manifest tests, 012=core.md+render,
013=block-dangerous.sh+hook tests.

Updated: 2026-09-20 (C35 created: TASK-008..015 ready; C33/C34 rows are archive
candidates for Phase F; lane-B TASK-233..236 untouched — peer-owned)
