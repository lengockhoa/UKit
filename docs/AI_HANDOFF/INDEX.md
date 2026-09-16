# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle C17 — Ponytail offline-max (solution-discipline wording + offline instruments)

| Task | Name | Status | Dependencies | Reviewer |
|------|------|--------|--------------|----------|
| TASK-001 | Ponytail preflight evidence record (PT-00) | done | none | bao-opus |
| TASK-002 | Offline metric protocol: schema, usage, scorer contract (PT-01) | done | none | bao-opus |
| TASK-003 | Delivery skill: ladder + index-first scan fix (PT-03a) | done | none | bao-opus |
| TASK-004 | Feature-implementer ladder, 3 mirror copies (PT-03b) | done | none | bao-opus |
| TASK-005 | Code-reviewer solution-discipline rubric (PT-04) | done | none | - |
| TASK-006 | Fixtures F01+F09 with good/bad selftests (PT-02a) | done | TASK-002 | bao-opus |
| TASK-007 | Fixtures F06+F11 with good/bad selftests (PT-02b) | done | TASK-002 | bao-opus |
| TASK-008 | Host driver core + fake-host failure tests (PT-05) | done | TASK-002 | bao-opus |
| TASK-009 | Release 2.4.0: version, truthful CHANGELOG, dry-run (PT-10) | done | TASK-003, TASK-004 | bao-opus |

Deferred to pilot cycle (needs approved spending cap): PT-06, PT-09 + remaining fixtures — see `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md`. PT-07/PT-08 (runtime lifecycle) deferred unless drift evidence appears.

## Cycle C18 — Gateway freeze root-cause closeout (doctor profile-scan + error-body surfacing + docs)

| Task | Name | Status | Dependencies | Reviewer |
|------|------|--------|--------------|----------|
| TASK-010 | gatewayProbe: surface HTTP error-body message in probe failures | ready | none | - |
| TASK-011 | doctor --gateway: advisory profile resilience-key scan | pending_review | none | - |
| TASK-012 | Gateway docs: delivery-gap + failure signature; STATUS/WORKLOG records; WORKLOG under budget | ready | TASK-010, TASK-011 | - |
