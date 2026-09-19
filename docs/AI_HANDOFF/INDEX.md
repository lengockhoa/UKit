# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: (idle) — last completed: C25 (see `archive/cycle-25/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|

## Queued future cycles (per roadmap §9 — next cycle starts here)

| ID group | Items | Depends on |
|---|---|---|
| DOC-201..206 (P2) | routing context-layer metadata, host capability matrix, doc contract validator, doctor/release integration, bug-doc consolidation, PROMPT_CACHING split | DOC-101/102 (C25, done) |
| DOC-301..305 (P3) | benchmark scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit | DOC-2xx + two release cycles |

## Carried follow-ups from C25 reviews (P3, non-blocking — fold into DOC-2xx planning)

- `templates/instructions/core.md` is 210 lines vs the §9.2 ≤160 warning-only target — revisit at DOC-3xx budget revisit.
- `ruleCoverageReport` (tests/consistency/helpers/semanticParity.js) silently skips absent rendered targets — consider fail-closed on missing files.
- `instructionRender.test.js` has a hardcoded PROMPT_CACHING floor; UKIT_INTERNALS has no pointer from `.omp/RULES.md` (intentional — marker-free budget).
- `docArchiveLinks.test.js:64` has an unreachable `liveAlias` branch (cosmetic).
- Executor Report template should require the EXECUTOR_TOOL/MODEL/SUBAGENT/RED_OUTPUT header explicitly — TASK-007 needed a re-review after late amendment.

Updated: 2026-09-19 (C25 cleared — DOC-201..206 unblocked for next cycle)
