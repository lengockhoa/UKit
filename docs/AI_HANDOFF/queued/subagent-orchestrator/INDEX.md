# Queued Handoff Index — Subagent Orchestrator

Status: QUEUED ONLY. Do not execute from this index while root `docs/AI_HANDOFF/RUN.md` C85 is active. Activation instructions in PLAN.md §1; root INDEX/RUN remain authoritative. `ready` below means specification-ready after revalidating source/tests-map at activation, not permission to run now.

|ID|Title|Wave|Size|Status|Dependencies|File|
|---|---|---:|---|---|---|---|
|SO-001|Freeze inventory, host boundaries and baseline corpus|0|M|queued|none|tasks/SO-001.md|
|SO-002|Provenance token and child-run telemetry|1|M|queued|SO-001|tasks/SO-002.md|
|SO-003|Task contract, bounded result refs and fallback|2|L|queued|SO-002|tasks/SO-003.md|
|SO-004|Host capability matrix and safe lazy disclosure|3|M|queued|SO-003|tasks/SO-004.md|
|SO-005|Typed delegation advice in shadow|3|M|queued|SO-003; serialize with SO-004 on overlap|tasks/SO-005.md|
|SO-006|Context manifest and isolated/curated builders|4|L|queued|SO-004,SO-005|tasks/SO-006.md|
|SO-007|Golden eval, independent review and rollout verdict|5|L|queued|SO-006|tasks/SO-007.md|

Deferred, not activation tasks: SO-008 adaptive budgets/small-model retrieval/extraction; SO-009 prompt-cache/fork-curated/semantic optimizations. Open new plan/task files only after SO-007 supplies evidence.
