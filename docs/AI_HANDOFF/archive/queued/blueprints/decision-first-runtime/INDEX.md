# Decision-first runtime — queued blueprint index

> 2026-09-24. **NOT** `docs/AI_HANDOFF/INDEX.md`; no `ready` executor tasks. DR labels are planning IDs, not canonical `TASK-xxx`. Rebase after live C53 settles; promote bounded slices per RULES.md. See `HANDOFF.md`.

| ID | Gate | Priority | Focus | Depends | Blueprint |
|---|---|---|---|---|---|
| DR-00 | G0 | P0 | Host capability, existing-owner & permission inventory | C53 closed | [task](tasks/DR-00.md) |
| DR-01 | G0 | P0 | Synthetic quality/cost benchmark + metric definitions | DR-00; coordinate DF-01, memory W0 | [task](tasks/DR-01.md) |
| DR-02 | G1 | P0 | Versioned operation/event/continuation contract + storage ADR | DR-00/01; align DF-02 | [task](tasks/DR-02.md) |
| DR-03 | G2 | P0 | Opt-in owned-process supervisor, output/artifact/cancel | DR-02, host feasible | [task](tasks/DR-03.md) |
| DR-04 | G2 | P0 | Crash/restart reconciliation and side-effect-safe retry | DR-03 | [task](tasks/DR-04.md) |
| DR-05 | G3 | P1 | Deterministic semantic filter + existing decision registry scheduler | DR-02/04 | [task](tasks/DR-05.md) |
| DR-06 | G4 | P0 | Minimal IR/VM durable continuation vertical slice | DR-04/05 | [task](tasks/DR-06.md) |
| DR-07 | G5 | P1 | Semantic output adapters + bounded context bridge | DR-06; coordinate DF/memory | [task](tasks/DR-07.md) |
| DR-08 | G5 | P0 | Existing-ledger completion/quality integration | DR-06/07 | [task](tasks/DR-08.md) |
| DR-09 | G6 | P2 | Measured auto-promotion/profiles/backpressure/resource mode | DR-08 + A/B | [task](tasks/DR-09.md) |
| DR-10 | G7 | P1 | Replay/diagnostics/rollout/packaging/release | DR-08/09; DF privacy gate | [task](tasks/DR-10.md) |

Status of all rows: `queued_blueprint`. Stop after G0 if host execution control cannot be proven; this is an explicit design decision, not an implementation blocker to work around by taking over the host. A task becomes `ready` only after new canonical IDs, exact real interfaces, source/test path re-selection, acceptance and wave ownership are set. All implementation slices off by default and individually reversible. No concurrent edits to C53, memory, or Data Foundation queue ownership without coordination.
