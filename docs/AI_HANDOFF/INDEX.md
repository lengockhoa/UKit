# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C44 — EAGAIN write failures, omp socket-closed, stale INDEX.md

Spec: `docs/AI_HANDOFF/SPEC.md` · Plan: `docs/AI_HANDOFF/PLAN.md`

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Transient-fs retry: shared helper + lock/write-path application | P0 | M | approved_minor | - | devin/swe-2 | tasks/TASK-001.md |
| TASK-002 | omp bridge resilience: transient-infra fail-open + de-sync host loop | P0 | L | approved_minor | - | devin/swe-2 | tasks/TASK-002.md |
| TASK-003 | Handoff procedure: read-back verification for state-file writes | P1 | S | changes_requested | - | devin/swe-2 | tasks/TASK-003.md |

Queued for future cycles (carried from C43 §2, unchanged):
- OMP-5 SessionEnd, OMP-7/8/9/10/11, CX-9, CX-11–14, F-1, F-6/7/9/11/12/13,
  RC-1b, RC-3a–e latency amplifiers.

Updated: 2026-09-22 (C44 planned — 3 tasks ready, all wave 1)
