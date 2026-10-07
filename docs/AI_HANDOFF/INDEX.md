# Handoff Task Index

<!--
Status values: ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C96 — Windows .sh hook launch fix: bash launcher on win32 + spawn-unavailable degrade (4 tasks; SPEC.md + PLAN.md)

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-C92-999 | C91+C92 bug-sweep wave (26+13 fix tasks) — archived to cycle-91 | - | - | done | - | - | archive/cycle-91/ |
|TASK-C93-999 | C93 residual hardening (3 tasks: doctor typed errors, uninstall corrupt-ledger, dead recovery branch) — archived to cycle-93 | - | - | done | - | - | archive/cycle-93/ |
|TASK-C94-999 | C94 advisor-plan skill + create-scope guard + advisor routing + queue contract (8 tasks, 2 auto-fix rounds) — archived to cycle-94 | - | - | done | - | - | archive/cycle-94/ |
|TASK-C95-999 | C95 five measured slowness/resource bugs (5 tasks, 1 fix round) — archived to cycle-95 | - | - | done | - | - | archive/cycle-95/ |
|TASK-001 | hook-process.mjs: win32 bash resolver + spawnFailed/errorCode signal | P0 | M | ready | - | - | tasks/TASK-001.md |
|TASK-002 | hook-chain-runner.mjs: resolver launch + spawn-unavailable degrade + emit-verdict/telemetry (deps: TASK-001) | P0 | M | ready | - | - | tasks/TASK-002.md |
|TASK-003 | omp bridge spawn-unavailable warning + doctor .sh launch-failure detection | P1 | M | ready | - | - | tasks/TASK-003.md |
|TASK-004 | *.sh eol=lf gitattributes + manifest item + CHANGELOG Unreleased (3.4.22) + docs | P1 | S | ready | - | - | tasks/TASK-004.md |

## Queued (next cycle)

- protect-files.sh Windows backslash paths — `protect-files.sh:114-123` matches `*/.git/*` etc. against forward-slash paths only; a win32 `file_path` like `C:\p\.git\x` may slip through once the gate runs on Windows (C96 plan review round 1; out of scope for C96).

- SO-008 adaptive budgets/model routing — TASK-C89-007 evidence floor unmet (8<9 qualifying runs; INCOMPARABLE).
- SO-009 prompt-cache/fork/semantic experiments — same TASK-C89-007 evidence gate.
- Measure roadmap GO criteria on live usage — needs measurement infrastructure first.
- planner-parity — omp `handoff-planner` has `§7 Global Constraints`; the Claude copy lacks it (pinned by `tests/audit/payloadDocs.test.js`). Agent-markdown change with its own parity surface; unrelated to advisor-plan, deferred (C94 plan review round 1, finding 13).

Updated: 2026-10-07 (C96 planned — 4 tasks ready; C95 archived 5/5 done).
