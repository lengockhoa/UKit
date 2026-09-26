# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C81 — Data Foundation & Flight Recorder live wiring (ship 3.1.0). Base: main.

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001 | Schema v1.1: envelope fields + memory/retrieval/outcome/anomaly/crash names | P0 | M | pending_review | - | - | tasks/TASK-001.md |
|TASK-002 | Recorder sampling policy (deterministic, critical never dropped) | P0 | M | approved_minor | - | devin/swe-2 | tasks/TASK-002.md |
|TASK-003 | Sealed-segment `.zst` compression + `none` fallback | P1 | M | approved_minor | devin/swe-2 | - | tasks/TASK-003.md |
|TASK-004 | Crash capture: bounded `crashes/` + signal handlers | P0 | S | changes_requested | - | devin/swe-2 | tasks/TASK-004.md |
|TASK-005 | Recorder lifecycle: memoized recorder, interval/exit flush, health | P0 | M | approved_minor | - | devin/swe-2 | tasks/TASK-005.md |
|TASK-006 | Ingestion lane: stored telemetry → adapters → recorder | P0 | L | changes_requested | devin/swe-2 | - | tasks/TASK-006.md |
|TASK-007 | Memory + retrieval instrumentation (metadata-only) | P1 | M | approved_minor | devin/swe-2 | - | tasks/TASK-007.md |
|TASK-008 | agentRuntime spans: execution/tool/model/verification | P0 | L | approved_minor | devin/swe-2 | devin/swe-2 | tasks/TASK-008.md |
|TASK-009 | CLI `ukit telemetry` (collect/status/digest/export/import) | P0 | M | critical_block | devin/swe-2 | devin/swe-2 | tasks/TASK-009.md |
|TASK-010 | Install-time `Documents/UKit Support` provisioning | P0 | S | approved_minor | devin/swe-2 | - | tasks/TASK-010.md |
|TASK-011 | Anomaly detection + projector crash/anomaly surfacing | P1 | L | changes_requested | - | devin/swe-2 | tasks/TASK-011.md |
|TASK-012 | Support projection scheduling (≥15min + post-collect) | P1 | M | approved_minor | devin/swe-2 | - | tasks/TASK-012.md |
|TASK-013 | Outcome signals: `outcome.observed` via feedback | P1 | S | approved | - | devin/swe-2 | tasks/TASK-013.md |
|TASK-014 | Evaluator runner: aiPacket → provider → findings → KB | P2 | L | approved_minor | devin/swe-2 | devin/swe-2 | tasks/TASK-014.md |
|TASK-015 | Golden corpus expansion + `--anomalies` bench flag | P1 | M | approved_minor | - | devin/swe-2 | tasks/TASK-015.md |
|TASK-016 | Doctor: flight-recorder health section | P1 | S | approved | - | devin/swe-2 | tasks/TASK-016.md |
|TASK-017 | Docs: OBSERVABILITY.md + README + CHANGELOG 3.1.0 | P2 | S | changes_requested | - | devin/swe-2 | tasks/TASK-017.md |
|TASK-018 | Release 3.1.0: bump→push→tag→GitHub Release→npm→verify | P0 | M | ready | - | - | tasks/TASK-018.md |

Updated: 2026-09-26 (C81 planned — 18 tasks, waves of ≤2)

Waves (authoritative `Wave:` field lives on each task file):
W1: 001,004 | W2: 002,003 | W3: 005,006 | W4: 007,008 | W5: 009,010 |
W6: 011,015 | W7: 012,013 | W8: 014,016 | W9: 017 | W10: 018
