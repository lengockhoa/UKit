# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C48 — v3 reshape remainder (M05.2 conformance rescope, shadow rollout, rename aftermath)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Engine conformance contract (M05.2 rescope): manifest + doc + consistency test | P1 | M | approved | ExT001 | devin/swe-2 | tasks/TASK-001.md |
| TASK-002 | `ukit doctor --conformance` flag | P2 | S | approved | - | devin/swe-2 | tasks/TASK-002.md |
| TASK-003 | Shadow stage semantics: stamp `riskEscalation.stage`, suppress Stop-gate enforcement under shadow | P1 | M | approved_minor | ExT003 | devin/swe-2 | tasks/TASK-003.md |
| TASK-004 | Stage-key shadow rollout: shipped config flip + rollback doc | P1 | S | approved | - | devin/swe-2 | tasks/TASK-004.md |
| TASK-005 | Rename aftermath: sweep stale `templates` refs from live docs + stale-path guard | P2 | M | changes_requested | - | devin/swe-2 | tasks/TASK-005.md |

Dependencies: TASK-002 ← TASK-001 (consumes manifest schema); TASK-004 ← TASK-003
(shadow must suppress enforcement before keys roll). Wave 1: 001, 003, 005.
Wave 2: 002, 004.

Updated: 2026-09-23 (C48 planned)
