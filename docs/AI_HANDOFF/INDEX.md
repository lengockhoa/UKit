# Handoff Task Index

<!--
Status values: ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C95 — resource/perf bug sweep (5 bugs; SPEC.md + PLAN.md)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-C92-999 | C91+C92 bug-sweep wave (26+13 fix tasks) — archived to cycle-91 | - | - | done | - | - | archive/cycle-91/ |
|TASK-C93-999 | C93 residual hardening (3 tasks: doctor typed errors, uninstall corrupt-ledger, dead recovery branch) — archived to cycle-93 | - | - | done | - | - | archive/cycle-93/ |
|TASK-C94-999 | C94 advisor-plan skill + create-scope guard + advisor routing + queue contract (8 tasks, 2 auto-fix rounds) — archived to cycle-94 | - | - | done | - | - | archive/cycle-94/ |
|TASK-C95-999 | C95 five measured slowness/resource bugs (5 tasks, 1 fix round) — archived to cycle-95 | - | - | done | - | - | archive/cycle-95/ |

## Queued (next cycle)

- SO-008 adaptive budgets/model routing — TASK-C89-007 evidence floor unmet (8<9 qualifying runs; INCOMPARABLE).
- SO-009 prompt-cache/fork/semantic experiments — same TASK-C89-007 evidence gate.
- Measure roadmap GO criteria on live usage — needs measurement infrastructure first.
- planner-parity — omp `handoff-planner` has `§7 Global Constraints`; the Claude copy lacks it (pinned by `tests/audit/payloadDocs.test.js`). Agent-markdown change with its own parity surface; unrelated to advisor-plan, deferred (C94 plan review round 1, finding 13).

Updated: 2026-10-07 (C95 archived — 5/5 done; pushed, not published to npm).
