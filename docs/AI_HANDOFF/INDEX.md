# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: 42 — docs/AI_REPORT findings remediation (B1-B3, C5/C7/C8, O1-O6) + report archival
Spec: `docs/AI_HANDOFF/SPEC.md` · Plan: `docs/AI_HANDOFF/PLAN.md`

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | B1+C8: runner decision short-circuit + invalid `:N` suffix warning | P0 | M | pending_review | - | - | `tasks/TASK-001.md` |
| TASK-002 | B2: `yarn test <files>` alias in the verification-minutes estimator | P1 | S | pending_review | - | - | `tasks/TASK-002.md` |
| TASK-003 | B3: strip `{{...}}` placeholders before parsing the omp config template | P1 | S | pending_review | - | - | `tasks/TASK-003.md` |
| TASK-004 | C7: pin hook-chain failure surfaces + document stderr-drop decision | P1 | M | pending_review | - | - | `tasks/TASK-004.md` |
| TASK-005 | C5: scoped mirror sync/check tool + wider parity coverage | P1 | L | pending_review | - | - | `tasks/TASK-005.md` |
| TASK-006 | O2+O5: audit snapshot provenance + measured append overhead | P2 | M | pending_review | - | - | `tasks/TASK-006.md` |
| TASK-007 | O4+O6: telemetry consumer audit + doctor fail-closed escalation | P2 | M | pending_review | - | - | `tasks/TASK-007.md` |
| TASK-008 | O1: no-staging telemetry arm path (engine half) | P2 | M | pending_review | - | - | `tasks/TASK-008.md` |
| TASK-009 | O1: wire telemetry into the four unmeasured hooks | P2 | M | pending_review | - | - | `tasks/TASK-009.md` |
| TASK-010 | O3: split stdin-stage time from execution time in telemetry rows | P2 | M | pending_review | - | - | `tasks/TASK-010.md` |
| TASK-011 | Archive the three remediated AI_REPORT files | P2 | S | ready | - | - | `tasks/TASK-011.md` |

## Wave plan

- Wave 1: TASK-001, TASK-002, TASK-003, TASK-005, TASK-006, TASK-008
- Wave 2: TASK-004 (dep TASK-001), TASK-007 (dep TASK-001), TASK-009 (dep TASK-008)
- Wave 3: TASK-010 (deps TASK-001, TASK-004, TASK-006, TASK-008)
- Wave 4: TASK-011 (deps TASK-001..TASK-010)

No two same-wave tasks modify the same file.

Updated: 2026-09-21 (C42 planning complete — 11 tasks ready)
