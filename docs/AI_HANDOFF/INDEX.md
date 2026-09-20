# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C38 — AI Freeze Audit remediation (base: main) · last completed: C37 (see `archive/cycle-37/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | OpenCode residual verification + stale audit rows | P1 | S | pending_review | - | - | tasks/TASK-001.md |
| TASK-002 | `{{compact.autoCompactWindow}}` literal root cause + repair | P1 | M | pending_review | - | - | tasks/TASK-002.md |
| TASK-003 | `allowUnsafeEval` knob + omp `eval` render gating | P1 | M | pending_review | Claude:feature-implementer (claude-sonnet-4-6) | - | tasks/TASK-003.md |
| TASK-004 | Approval-surface invariant tests (§7 revert class) | P1 | S | pending_review | - | - | tasks/TASK-004.md |
| TASK-005 | `permissionPolicy.js` unified semantic compiler | P1 | M | pending_review | - | - | tasks/TASK-005.md |
| TASK-006 | Doctor permission report + `--permissions`/`--json` | P1 | M | pending_review | - | - | tasks/TASK-006.md |
| TASK-007 | No-freeze shared semantic matrix (3 hosts) | P1 | M | pending_review | - | - | tasks/TASK-007.md |
| TASK-008 | Docs sync + release 2.7.3 + npm publish | P1 | M | pending_review | - | - | tasks/TASK-008.md |

Waves: W1=T001+T002 · W2=T003 · W3=T004+T005 · W4=T006+T007 · W5=T008
Deps: T003←T002 · T004←T003 · T005←T003 · T006←T005 · T007←T005 · T008←all.
Same-wave pairs have disjoint file sets (maxParallelAgents=2 honored).

Updated: 2026-09-20 (C38 planned — 8 tasks ready, pending P2.5 plan review)
