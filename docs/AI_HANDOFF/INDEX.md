# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C84 — C83 playbook backlog implementation (BL-001..012, roadmap P1+P2)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|Codex capability probes (BL-001+BL-002)|- |S |approved_minor|none|devin/swe-2 |tasks/TASK-001.md|
|TASK-002|Route-audit schema gap + ring spill (BL-003+BL-004)|- |M |approved|omp:task C84-E002|devin/swe-2 |tasks/TASK-002.md|
|TASK-003|Live-emit session-boot caller (BL-005)|- |M |approved_minor|omp:task C84-E003|devin/swe-2 |tasks/TASK-003.md|
|TASK-004|Shared route resolver split-brain fix (BL-006)|- |L |critical_block|omp:task C84-E004|devin/swe-2 |tasks/TASK-004.md|
|TASK-005|outcome.observed terminal emitters (BL-007)|- |M |approved_minor|omp:task C84-E005|devin/swe-2 |tasks/TASK-005.md|
|TASK-006|Codex advisory-fallback contract (BL-008)|- |M |pending_review|omp:task C84-E006|devin/swe-2 |tasks/TASK-006.md|
|TASK-007|Playbook registry + playbookId + investigation (BL-009+BL-012)|- |L |critical_block|omp:task C84-E007|devin/swe-2 |tasks/TASK-007.md|
|TASK-008|Small-feature fast path end-to-end (BL-010)|- |M |pending_review|omp:task C84-E008|- |tasks/TASK-008.md|
|TASK-009|bug-fix merge pass + completion predicate (BL-011)|- |M |pending_review|omp:task C84-E009|- |tasks/TASK-009.md|

|TASK-C83 | C83 pstack→UKit playbook advisor study — 11 docs/spec tasks, all approved (2 fix rounds) | - | - | done | - | devin/swe-2 | archive/cycle-83/ |

## Queued (not tasked this cycle)

- BL-013..BL-033 (roadmap phases P3–P6: history extractor, verification map, review
  policy, cross-check, decision-plane coverage, fix-loop escalation, tier selection,
  12 remaining playbooks, autonomous-run, VM promotion, release cluster, prototype) —
  see `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md`; gated on C84's P1+P2 GO criteria.

Updated: 2026-09-27
