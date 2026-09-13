# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle C17 — Ponytail offline-max (solution-discipline wording + offline instruments)

| Task | Name | Status | Dependencies | Reviewer |
|------|------|--------|--------------|----------|
| TASK-001 | Ponytail preflight evidence record (PT-00) | approved_minor | none | bao-opus |
| TASK-002 | Offline metric protocol: schema, usage, scorer contract (PT-01) | changes_requested | none | bao-opus |
| TASK-003 | Delivery skill: ladder + index-first scan fix (PT-03a) | approved_minor | none | bao-opus |
| TASK-004 | Feature-implementer ladder, 3 mirror copies (PT-03b) | approved | none | bao-opus |
| TASK-005 | Code-reviewer solution-discipline rubric (PT-04) | approved | none | - |
| TASK-006 | Fixtures F01+F09 with good/bad selftests (PT-02a) | approved_minor | TASK-002 | bao-opus |
| TASK-007 | Fixtures F06+F11 with good/bad selftests (PT-02b) | approved_minor | TASK-002 | bao-opus |
| TASK-008 | Host driver core + fake-host failure tests (PT-05) | approved_minor | TASK-002 | bao-opus |
| TASK-009 | Release 2.4.0: version, truthful CHANGELOG, dry-run (PT-10) | approved | TASK-003, TASK-004 | bao-opus |

Deferred to pilot cycle (needs approved spending cap): PT-06, PT-09 + remaining fixtures — see `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md`. PT-07/PT-08 (runtime lifecycle) deferred unless drift evidence appears.
