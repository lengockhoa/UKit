# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: none (C24 done → archive/cycle-24/) · Source backlog: `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|

## Queued future cycles (per roadmap §9 — next cycle starts here)

| ID group | Items | Depends on |
|---|---|---|
| DOC-101..107 (P1) | rule IDs, core/overlay renderer, parity→semantic migration, root shrink ≥25%, WORKLOG rotation + MEMORY cleanup, PI_SPEC archive, root README refactor | DOC-001/002 (C24 done) |
| DOC-201..206 (P2) | routing context-layer metadata, host capability matrix, doc contract validator, doctor/release integration, bug-doc consolidation, PROMPT_CACHING split | DOC-101/102 |
| DOC-301..305 (P3) | benchmark scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit | DOC-2xx + two release cycles |

Updated: 2026-09-19 (C24 closed — all 7 tasks done, released 2.6.6)
