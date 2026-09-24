# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C54 — Data Foundation & Flight Recorder + unic-decision first-class (planning done)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|unic-decision first-class documentation guide|P0|M| approved_minor |-|unic/unic-smart|tasks/TASK-001.md|
|TASK-002|Synthetic corpus, bench harness, measurement baseline|P0|M| approved_minor | unic/unic-smart |-|tasks/TASK-002.md|
|TASK-003|Semantic schema, registry and validation|P0|M| changes_requested |-|-|tasks/TASK-003.md|
|TASK-004|Privacy gate: redaction before persistence|P0|M| approved_minor | unic/unic-smart |-|tasks/TASK-004.md|
|TASK-005|unic-decision config binding: modelRoles.decision|P0|M| approved_minor | devin/swe-2 |-|tasks/TASK-005.md|
|TASK-006|Segment store: integrity, recovery, rotation, hard caps|P0|M| changes_requested | devin/swe-2 |-|tasks/TASK-006.md|
|TASK-007|Bounded recorder: emit, spans, stage config, flush|P0|M| approved_minor | devin/swe-2 |-|tasks/TASK-007.md|
|TASK-008|Deterministic analytics: summary, rebuild, digest|P1|M| approved_minor |-|devin/swe-2|tasks/TASK-008.md|
|TASK-009|UKit Support projector: OS paths, atomic sanitized snapshot|P0|M| approved |-|-|tasks/TASK-009.md|
|TASK-010|Provenance adapters over existing owners|P1|M| approved_minor |-|devin/swe-2|tasks/TASK-010.md|
|TASK-011|Portable support bundle: manifest, renderer, safe import|P0|M| approved_minor |-|devin/swe-2|tasks/TASK-011.md|
|TASK-012|Fingerprints, anomalies and opportunity ranking|P1|M| approved_minor |-|devin/swe-2|tasks/TASK-012.md|
|TASK-013|Optimization knowledge base and offline evaluator packet|P2|M| done |-|Rev013-2|tasks/TASK-013.md|
|TASK-014|Golden corpus evaluation: scorecard and replay|P1|M| approved_minor |-|devin/swe-2|tasks/TASK-014.md|
|TASK-015|Rollout flags, cross-engine gates and release|P0|L| approved_minor |-|devin/swe-2|tasks/TASK-015.md|

Queued (future cycles, NOT this cycle): decision-first-runtime DR-* (user iterates separately, EXCLUDED); ukit-memory M00-*–M06-* (planning input; W0/W1 coordination points absorbed into SPEC §14 defaults).

Updated: 2026-09-24 (C54 planning done — 15 tasks ready)
