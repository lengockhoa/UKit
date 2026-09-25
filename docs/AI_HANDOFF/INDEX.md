# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C58 — ukit-memory W2 (safe writes, schema, governance). Base: `main` @ `905ec328`.
Waves (≤2 parallel, disjoint file sets):
- W1: TASK-001 (records.js schema), TASK-002 (writeGuard + scanner)
- W2: TASK-003 (recordStore/fileOps durability) — deps: 001
- W3: TASK-004 (mutateMemory + storeV2/userMemory) — deps: 001,002,003
- W4: TASK-005 (lifecycle/migrate/cache sweep), TASK-006 (classification) — deps: 004
- W5: TASK-007 (CLI + export redaction), TASK-008 (lc/do writers) — deps: 005/004

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-001|Versioned record schema + fail-safe normalize|P0|M|pending_review|-|devin/swe-2|tasks/TASK-001.md|
|TASK-002|Write guard: scanner ext + guard/redact payload|P0|M|pending_review|-|devin/swe-2|tasks/TASK-002.md|
|TASK-003|Store durability: generation/tombstones/quarantine/fsync|P0|M|pending_review|-|devin/swe-2|tasks/TASK-003.md|
|TASK-004|mutateMemory single entry + storeV2/userMemory rewiring|P0|L|pending_review|-|devin/swe-2|tasks/TASK-004.md|
|TASK-005|Lifecycle: forget/purge, tombstone migration, cache sweep|P0|M|pending_review|-|devin/swe-2|tasks/TASK-005.md|
|TASK-006|Deterministic write classification + REVIEW queue|P1|M|pending_review|-|devin/swe-2|tasks/TASK-006.md|
|TASK-007|CLI write ops + purge cmd + export redaction|P0|M|pending_review|-|devin/swe-2|tasks/TASK-007.md|
|TASK-008|learningCandidates/deltaOverlays via mutateMemory|P1|M|pending_review|-|devin/swe-2|tasks/TASK-008.md|

Queued (not this cycle): ukit-memory W3–W6 (queued/ukit-memory/PLAN.md),
decision-first-runtime G1–G7, data-foundation.

Updated: 2026-09-25 (C58 planned — 8 tasks ready)
