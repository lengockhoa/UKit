# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | pending_review | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C78 — crash-bug sweep: 24 confirmed bugs → 15 file-disjoint tasks (inventory: docs/AI_HANDOFF/inventory/c78-bug-inventory.md). All Dependencies: none; execution paced by maxParallelAgents=2.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | eventStore: guard JSONL reads + migrateJournal per-file read | - | M | approved_minor | - | devin/swe-2 | tasks/TASK-001.md |
|TASK-002 | vmEngine: guard plan-file parse + continuation replay | - | M | approved_minor | - | devin/swe-2 | tasks/TASK-002.md |
|TASK-003 | output: guard persistRawOutput tee write | - | S | approved_minor | devin/swe-2 | devin/swe-2 | tasks/TASK-003.md |
|TASK-004 | diagnostics: guard loadJournal TOCTOU read | - | S | approved_minor | - | devin/swe-2 | tasks/TASK-004.md |
|TASK-005 | dynamicWorkflow: catch runner/fallback throws | - | S | approved | - | devin/swe-2 | tasks/TASK-005.md |
|TASK-006 | token: guard readPromptCacheEntry touch write | - | S | approved | - | devin/swe-2 | tasks/TASK-006.md |
|TASK-007 | index query lane: null-row + non-array-items guards | - | L | changes_requested | - | devin/swe-2 | tasks/TASK-007.md |
|TASK-008 | buildIndex: guard classifyArchetypes symbol-name deref | - | S | approved_minor | - | devin/swe-2 | tasks/TASK-008.md |
|TASK-009 | selectItems: auto-include filtered-out required deps | - | M | approved | devin/swe-2 | - | tasks/TASK-009.md |
|TASK-010 | instructionRenderer: typed read errors + mkdir before write | - | S | approved_minor | devin/swe-2 | - | tasks/TASK-010.md |
|TASK-011 | decision client+protocol: never-throws + candidates guard | - | S | approved | devin/swe-2 | devin/swe-2 | tasks/TASK-011.md |
|TASK-012 | audit-perf.mjs: arg value + settings parse + main catch | - | S | approved | devin/swe-2 | - | tasks/TASK-012.md |
|TASK-013 | parallel-agents.mjs: zero wall-clock reduce crash | - | S | pending_review | - | - | tasks/TASK-013.md |
|TASK-014 | recorder-overhead.mjs: guard top-level corpus load | - | S | approved_minor | - | devin/swe-2 | tasks/TASK-014.md |
|TASK-015 | decision-coverage.mjs: guard scan reads + main catch | - | S | approved_minor | - | devin/swe-2 | tasks/TASK-015.md |

Updated: 2026-09-25 (C78 implement complete — 15/15 PASS → pending_review)
