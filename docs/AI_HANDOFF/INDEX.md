# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done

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

C18 closed 2026-09-17 — all three tasks `done` (commit a9a4092). Retained here for history; see `docs/AI_HANDOFF/archive/C18-PLAN-gateway-freeze-closeout.md`.

## Cycle C19 — Intermittent hang liveness hardening

| Task | Name | Status | Dependencies | Reviewer |
|------|------|--------|--------------|----------|
| TASK-013 | Align checked-in gateway fail-fast posture | done | none | bao-opus |
| TASK-014 | Bound hook stdin before shell materialization | done | none | bao-opus |
| TASK-015 | Remove synchronous work from hot hook deadlines | done | TASK-014 | bao-opus |
| TASK-016 | Kill timed-out hook process trees | done | TASK-015 | bao-opus |
| TASK-017 | Make context scanning tail-bounded and async | done | TASK-014 | bao-opus |
| TASK-018 | Classify output overflow and cap hook-chain latency | done | TASK-016 | bao-opus |
| TASK-019 | Add direct-hook latency telemetry | done | TASK-014, TASK-016, TASK-018 | bao-opus |
| TASK-020 | Reuse index discovery snapshot | done | none | bao-opus |
| TASK-021 | Bound discovery and contain symlinks | done | TASK-020 | bao-opus |
| TASK-022 | Limit index I/O concurrency and propagate cancellation | done | TASK-020, TASK-021 | - |
| TASK-023 | Make refresh `--changed` incremental | done | TASK-020, TASK-021, TASK-022 | bao-opus |
| TASK-024 | Serialize task-watchdog state updates | done | TASK-028 | bao-opus |
| TASK-025 | Coordinate Stop decisions once | done | TASK-024, TASK-027, TASK-028 | bao-opus |
| TASK-026 | Add vibecode liveness circuit breaker | done | TASK-027 | - |
| TASK-027 | Preserve ledger evidence on lock timeout | done | TASK-028 | bao-opus |
| TASK-028 | Replace blocking lock waits with abortable backoff | done | TASK-015 | - |
| TASK-029 | Negotiate context capacity instead of hard-coding 500k | done | TASK-017 | bao-opus |
| TASK-030 | Budget and cache skill-router hot paths | done | TASK-014, TASK-015 | bao-opus |
| TASK-031 | Remove OMP payload maintenance from critical path | done | TASK-014, TASK-016, TASK-018 | - |
| TASK-032 | Add liveness integration suite and classifier | done | TASK-013–TASK-031 | bao-opus |
| TASK-033 | Machine-envelope lane in sensitive-data gate (notifications deliver, prompts stay fail-closed) | done | - | bao-opus |
| TASK-034 | Deflake hook-suite intermittents (stateConcurrencySweep + oversize-refusal timeout) | done | - | bao-opus |
| TASK-035 | Install ships every packaged runtime module (directory scan) | done | - | - |

## Cycle C20 — PROJECT_IMPORTANT.md feature (approved spec, release 2.5.0)

| Task | Name | Status | Dependencies | Reviewer |
|------|------|--------|--------------|----------|
| TASK-036 | Shared secret-value scanner (source side) | done | none | - |
| TASK-037 | Source-side inspector + renderer + fixtures | done | TASK-036 | - |
| TASK-038 | Installed runtime mirrors + parity gate | done | TASK-036, TASK-037 | - |
| TASK-039 | sensitive-data-guard.sh consumes shared scanner | done | TASK-038 | - |
| TASK-040 | Seed-once install semantics (template + manifest + race-safe apply) | done | none | - |
| TASK-041 | Claude SessionStart wiring: hook template + manifest + settings | done | TASK-038, TASK-040 | - |
| TASK-042 | omp bridge event map + exact-once compact fix | done | TASK-038, TASK-041 | - |
| TASK-043 | Codex/OpenCode AGENTS.md fallback | done | none | - |
| TASK-044 | Status + doctor typed contract | done | TASK-037, TASK-038, TASK-040, TASK-041, TASK-042, TASK-043 | - |
| TASK-045 | Uninstall backup + preserve | done | TASK-040 | - |
| TASK-046 | Security/liveness/cache/artifact regression gate | done | TASK-036–TASK-045 | - |
| TASK-047 | Mandatory 3-lane fresh-context review | done | TASK-046 | - |
| TASK-048 | Docs + atomic 2.5.0 release | done | TASK-047 | - |

## Cycle C21 — Hang/idle/silent-block audit + fix (release 2.6.2)

| Task | Name | Status | Dependencies | Reviewer |
|------|------|--------|--------------|----------|
| TASK-049 | Lane-A audit: hook scripts + stdin staging + registration | done | none | - |
| TASK-050 | Lane-B audit: runtime modules + index helpers + omp bridge + cache growth | done | none | - |
| TASK-051 | Lane-C audit: CLI + source core + diagnostics | done | none | - |
| TASK-052 | Lane-D audit: wiring, state machinery, config drift | done | none | - |
| TASK-053 | Consolidate BUGS-2.6.2.md + gate ≥10 confirmed | done | TASK-049, TASK-050, TASK-051, TASK-052 | - |
| TASK-054 | Lane-A fixes: hooks, stdin staging, announcements | pending_review | TASK-053 | - |
| TASK-055 | Lane-B fixes: runtime, index helpers, omp bridge, cache growth | pending_review | TASK-053 | - |
| TASK-056 | Lane-C fixes: CLI, source core, diagnostics | pending_review | TASK-053 | - |
| TASK-057 | Lane-D fixes: wiring, manifest, handoff-state machinery | pending_review | TASK-053 | - |
| TASK-058 | Regression gate: full suite + announcement sweep + verify | ready | TASK-054, TASK-055, TASK-056, TASK-057 | - |
| TASK-059 | Docs + atomic 2.6.2 release | ready | TASK-058 | - |
