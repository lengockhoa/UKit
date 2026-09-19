# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C25 · Source backlog: `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 P1 (DOC-101..107) · Spec: `docs/AI_HANDOFF/SPEC.md`

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | DOC-105: rotate WORKLOG.md + clean MEMORY.md | P1 | S | pending_review | - | - | tasks/TASK-001.md |
| TASK-002 | DOC-107: user-first root README (+ wave-1 registry batch) | P1 | M | pending_review | - | - | tasks/TASK-002.md |
| TASK-003 | DOC-101: rule IDs + markers + BMK mapping | P1 | M | pending_review | - | - | tasks/TASK-003.md |
| TASK-004 | DOC-106: archive PROJECT_IMPORTANT_SPEC.md | P1 | S | pending_review | - | - | tasks/TASK-004.md |
| TASK-005 | DOC-102: deterministic core/overlay renderer | P1 | L | pending_review | - | - | tasks/TASK-005.md |
| TASK-006 | DOC-103: parity tests → semantic/generated checks | P1 | M | pending_review | - | - | tasks/TASK-006.md |
| TASK-007 | DOC-104: shrink root contracts ≥25% + registry updates | P1 | L | pending_review | - | - | tasks/TASK-007.md |

Wave layout (dependencies): W1 = TASK-001+002+003+004 (disjoint files; registry edits batched into TASK-002) → W2 = TASK-005 (dep TASK-003) → W3 = TASK-006 (dep TASK-005) → W4 = TASK-007 (dep TASK-006).

## Queued future cycles (per roadmap §9 — next cycle starts here)

| ID group | Items | Depends on |
|---|---|---|
| DOC-201..206 (P2) | routing context-layer metadata, host capability matrix, doc contract validator, doctor/release integration, bug-doc consolidation, PROMPT_CACHING split | DOC-101/102 (C25) |
| DOC-301..305 (P3) | benchmark scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit | DOC-2xx + two release cycles |

Updated: 2026-09-19 (C25 implement done — 7 tasks pending review)
