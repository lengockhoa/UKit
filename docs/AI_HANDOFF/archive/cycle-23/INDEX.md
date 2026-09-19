# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C23 · Target release: 2.6.5 · Base: main @ 2.6.4 · Spec: `docs/AI_HANDOFF/SPEC.md` · Register: `docs/AI_HANDOFF/BUGS-2.6.5.md` (created by TASK-076)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-071 | Lane-A audit: hooks + staging + post-C22 regression surface | high | M | ready | - | - | tasks/TASK-071.md |
| TASK-072 | Lane-B audit: runtime/index/omp/storage + async-export census | high | L | ready | - | - | tasks/TASK-072.md |
| TASK-073 | Lane-C audit: CLI + src core + scripts + src-side async callers | high | M | ready | - | - | tasks/TASK-073.md |
| TASK-074 | Lane-D audit: wiring/manifest/RUN.md consumers + config drift | high | M | ready | - | - | tasks/TASK-074.md |
| TASK-075 | Lane-E audit (RESIDUAL): 25 C22 fixes re-verify + suspects + async census + lockout | high | L | ready | - | - | tasks/TASK-075.md |
| TASK-076 | Consolidate BUGS-2.6.5.md + ≥10 NEW confirmed gate | high | M | ready | - | - | tasks/TASK-076.md |
| TASK-077 | Lane-A fixes (hooks/staging/announce) | high | L | implemented | claude-code | - | tasks/TASK-077.md |
| TASK-078 | Lane-B fixes (runtime/storage + async-boundary) | high | L | implemented | claude-code | - | tasks/TASK-078.md |
| TASK-079 | Lane-C fixes (CLI/core/scripts) | high | L | implemented | claude-code | - | tasks/TASK-079.md |
| TASK-080 | Lane-D fixes (wiring/manifest/handoff-state) | high | M | cancelled_superseded | - | - | tasks/TASK-080.md |
| TASK-081 | Regression gate: suite + §8 sweep + parity + async re-census + residual re-verify | high | M | implemented | claude-code | - | tasks/TASK-081.md |
| TASK-082 | Docs sync + atomic 2.6.5 release (publish pre-approved) | high | M | ready | - | - | tasks/TASK-082.md |

Updated: 2026-09-19 (C23 planning complete — ready for executor)

<!--
Wave/dependency graph:
  W1 parallel audits: 071, 072, 073, 074, 075 (all read-only, unique audit-file writes)
  W2 gate: 076 ← all five audits
  W3 parallel fixes: 077, 078, 079, 080 ← 076 (lane with 0 rows → cancelled_superseded; lane E has NO fix task)
  W4 gate: 081 ← 077+078+079+080
  W5 release: 082 ← 081
-->
