# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done
-->

Cycle: C43 — Stall/hang fixes from AI_REPORT 2026-09-21-NORMAL_CHAT_STALL

Spec: `docs/AI_HANDOFF/SPEC.md` · Plan: `docs/AI_HANDOFF/PLAN.md`

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | CX-8 atomic+locked route-state writes | high | M | approved | Exec001 | devin/swe-2 | tasks/TASK-001.md |
| TASK-002 | OMP-3/F-2 omp receipt dedupe + harness | high | M | approved_minor | Exec002 | devin/swe-2 | tasks/TASK-002.md |
| TASK-003 | RC-4+OMP-1+F-3+F-4 breaker-freeze family | high | L | approved | Exec003 | devin/swe-2 | tasks/TASK-003.md |
| TASK-004 | F-5/F-5b withFileLock policy + reclaim | high | M | approved | Exec004b | devin/swe-2 | tasks/TASK-004.md |
| TASK-005 | F-15 verifier-classification | medium | S | approved_minor | Exec005 | devin/swe-2 | tasks/TASK-005.md |
| TASK-006 | F-RC-2 runner exits after verdict | high | M | approved_minor | Exec006 | devin/swe-2 | tasks/TASK-006.md |
| TASK-007 | F-10/OMP-2 omp Stop parity | high | L | approved_minor | Exec007 | devin/swe-2 | tasks/TASK-007.md |
| TASK-008 | OMP-6+F-8+CX-10 staging/sessionId/codex | medium | M | changes_requested | orchestrator | devin/swe-2 | tasks/TASK-008.md |

Queued for C44 (out of scope, PLAN.md §2): §D item 10 hardening (F-1, F-13,
OMP-5, OMP-9, CX-9, F-6/F-7/F-9/F-11); RC-1b, RC-3a/3b/3c/3d-e amplifiers;
OMP-4, OMP-7/8/10/11, CX-11–14, F-12.

Updated: 2026-09-21 (C43 planned — 8 tasks ready)
