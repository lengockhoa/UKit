# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C32 — Self-improvement phases 2–4 (feedback capture, promotion lanes, tuning loop)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-227 | Feedback events collector + `ukit feedback` | high | M | pending_review | - | - | `tasks/TASK-227.md` |
| TASK-228 | Telemetry emitters (audit skillIds + lane JSONL) | high | M | pending_review | - | - | `tasks/TASK-228.md` |
| TASK-229 | Skill accuracy + lane stats + metrics sections | high | M | pending_review | - | - | `tasks/TASK-229.md` |
| TASK-230 | `ukit memory learn` pattern proposals | medium | M | pending_review | - | - | `tasks/TASK-230.md` |
| TASK-231 | `memory promote` + `memory episode` + SessionEnd hook | medium | L | pending_review | - | - | `tasks/TASK-231.md` |
| TASK-232 | `learning.*` config + tuning suggestions | medium | M | pending_review | - | - | `tasks/TASK-232.md` |

Waves: W1 = 227 ∥ 228 · W2 = 229 (deps 227,228) ∥ 230 · W3 = 231 (dep 230) ∥ 232 (dep 229)

Updated: 2026-09-20 (C32 planned — 6 tasks ready; plan revised after review round 1; spec: `SPEC.md`, plan: `PLAN.md`)
