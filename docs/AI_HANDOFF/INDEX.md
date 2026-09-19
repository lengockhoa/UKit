# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C24 · Target release: 2.6.6 · Base: main @ 2.6.5 · Spec: `docs/AI_HANDOFF/SPEC.md` · Source: `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 P0

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | DOC-001: documentation ownership/source registry + validation test | high | L | ready | - | - | tasks/TASK-001.md |
| TASK-002 | DOC-002: cross-agent benchmark corpus spec+fixtures+structural test | high | L | ready | - | - | tasks/TASK-002.md |
| TASK-003 | DOC-003: package reference-integrity artifact test | high | L | ready | - | - | tasks/TASK-003.md |
| TASK-004 | DOC-004: owner-file preservation lifecycle tests | high | L | ready | - | - | tasks/TASK-004.md |
| TASK-005 | DOC-005: STATUS.md live snapshot + verbatim archive | high | M | ready | - | - | tasks/TASK-005.md |
| TASK-006 | DOC-006: adapter stale-version prose removal + scan test | high | M | ready | - | - | tasks/TASK-006.md |
| TASK-007 | Closeout: CHANGELOG + 2.6.6 bump + npm publish + WORKLOG | high | M | ready | - | - | tasks/TASK-007.md |

Updated: 2026-09-19 (C24 planning complete — ready for executor)

<!--
Wave/dependency graph (maxParallelAgents=2 → orchestrator batches ≤2 per wave):
  W1: TASK-001 (none), TASK-003 (none)
  W2: TASK-002 ←001 · TASK-004 ←001 · TASK-005 ←001 · TASK-006 ←001
  W3: TASK-007 ← all
Same-wave write check: W1 disjoint (manifests+consistency vs integration+package.json line);
W2 disjoint (fixtures/benchmarks vs integration vs docs+registry-budget vs adapter docs+consistency);
package.json split across W1/W3 legal; documentation.yaml split across W1/W2 legal.
-->

## Queued future cycles (per roadmap §9 — do NOT start this cycle)

| ID group | Items | Depends on |
|---|---|---|
| DOC-101..107 (P1) | rule IDs, core/overlay renderer, parity→semantic migration, root shrink ≥25%, WORKLOG rotation + MEMORY cleanup, PI_SPEC archive, root README refactor | DOC-001/002 (this cycle) |
| DOC-201..206 (P2) | routing context-layer metadata, host capability matrix, doc contract validator, doctor/release integration, bug-doc consolidation, PROMPT_CACHING split | DOC-101/102 + this cycle |
| DOC-301..305 (P3) | benchmark scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit | DOC-2xx + two release cycles |
