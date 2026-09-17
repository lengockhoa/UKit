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
| TASK-010 | gatewayProbe: surface HTTP error-body message in probe failures | done | none | bao-opus |
| TASK-011 | doctor --gateway: advisory profile resilience-key scan | done | none | bao-opus |
| TASK-012 | Gateway docs: delivery-gap + failure signature; STATUS/WORKLOG records; WORKLOG under budget | done | TASK-010, TASK-011 | bao-opus |

C18 remains open and is not superseded by C19. Its tasks retain their current states and can proceed independently unless they touch the same files as an active C19 wave.

## Cycle C19 — Intermittent hang liveness hardening

| Task | Name | Status | Dependencies | Reviewer |
|------|------|--------|--------------|----------|
| TASK-013 | Align checked-in gateway fail-fast posture | changes_requested | none | bao-opus |
| TASK-014 | Bound hook stdin before shell materialization | critical_block | none | bao-opus |
| TASK-015 | Remove synchronous work from hot hook deadlines | changes_requested | TASK-014 | bao-opus |
| TASK-016 | Kill timed-out hook process trees | critical_block | TASK-015 | bao-opus |
| TASK-017 | Make context scanning tail-bounded and async | changes_requested | TASK-014 | bao-opus |
| TASK-018 | Classify output overflow and cap hook-chain latency | pending_review | TASK-016 | - |
| TASK-019 | Add direct-hook latency telemetry | changes_requested | TASK-014, TASK-016, TASK-018 | bao-opus |
| TASK-020 | Reuse index discovery snapshot | changes_requested | none | bao-opus |
| TASK-021 | Bound discovery and contain symlinks | changes_requested | TASK-020 | bao-opus |
| TASK-022 | Limit index I/O concurrency and propagate cancellation | pending_review | TASK-020, TASK-021 | - |
| TASK-023 | Make refresh `--changed` incremental | critical_block | TASK-020, TASK-021, TASK-022 | bao-opus |
| TASK-024 | Serialize task-watchdog state updates | critical_block | TASK-028 | bao-opus |
| TASK-025 | Coordinate Stop decisions once | critical_block | TASK-024, TASK-027, TASK-028 | bao-opus |
| TASK-026 | Add vibecode liveness circuit breaker | pending_review | TASK-027 | - |
| TASK-027 | Preserve ledger evidence on lock timeout | changes_requested | TASK-028 | bao-opus |
| TASK-028 | Replace blocking lock waits with abortable backoff | pending_review | TASK-015 | - |
| TASK-029 | Negotiate context capacity instead of hard-coding 500k | changes_requested | TASK-017 | bao-opus |
| TASK-030 | Budget and cache skill-router hot paths | changes_requested | TASK-014, TASK-015 | bao-opus |
| TASK-031 | Remove OMP payload maintenance from critical path | pending_review | TASK-014, TASK-016, TASK-018 | - |
| TASK-032 | Add liveness integration suite and classifier | changes_requested | TASK-013–TASK-031 | bao-opus |
| TASK-033 | Machine-envelope lane in sensitive-data gate (notifications deliver, prompts stay fail-closed) | changes_requested | - | bao-opus |
| TASK-034 | Deflake hook-suite intermittents (stateConcurrencySweep + oversize-refusal timeout) | approved_minor | - | bao-opus |
