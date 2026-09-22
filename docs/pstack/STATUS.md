# pstack Integration Status

> Updated: 2026-09-22
> Tracking scope: only `docs/pstack/`
> Runtime truth: current UKit source and tests

## Current State

The broad pstack intake has been reduced to six merge-first streams and sixteen incremental milestones. The controlled-expansion documentation is complete: the 18,375-line master has an exhaustive section index; all 202 stable named intake items have traceability decisions; and contracts, dependencies, file-level implementation surfaces, test coverage, migration/rollback, and implementation tasks are specified. No runtime implementation from these roadmaps has begun.

Fresh upstream access failed during the architecture session because the web tool reported model/backend unavailability. The master records pstack snapshot `0.15.2`, observed on 2026-09-21. Every implementation stream must revalidate current upstream before adapting behavior.

## Program Board

| Stream | Status | Milestones | Existing owners | Exit evidence |
|---|---|---:|---|---|
| M01 Unified route, rigor, Fast Path | Ready | 1.1-1.4 | execution contracts, task router, runtime config, mirrors | parity, golden classification, Fast Path, escalation tests |
| M02 Bug fix and issue implementation | Planned | 2.1-2.3 | router, triage, resolver, impact, workflow policy | capability, bug-scenario, issue-scope fixtures |
| M03 Verification, evidence, conditional design | Planned | 3.1-3.3 | verification plan, impact, ledger, model/review policy | artifact, precedent/novelty, design-depth tests |
| M04 Continuity and safe learning | Planned | 4.1-4.2 | continuation, ledger, handoff, memory/learning | resume, invalidation, scope/promotion tests |
| M05 Evaluation and cross-engine rollout | Planned/continuous | 5.1-5.2 | tests, diagnostics, adapter parity | baseline comparison and engine conformance |
| M06 Advanced experiments | Deferred | 6.1-6.2 | existing orchestrator and model tiers | measured net gain or explicit rejection |

Allowed statuses are `Planned`, `Ready`, `In progress`, `Blocked`, `Implemented`, `Evaluated`, `Deferred`, and `Rejected`. A stream is not `Implemented` until source, installed mirrors, and targeted tests are complete. It is not `Evaluated` until behavior and cost gates pass.

## Locked Consolidation Decisions

- Do not clone pstack commands, skills, packages, or its full subsystem map.
- Use one resolved task route; Adaptive Rigor is a contract dimension, not a second router.
- Merge Fast Path into `tiny-fix`/`local-fix`.
- Merge Ceremony Budget into execution contracts and route policy.
- Merge dynamic escalation into current route/ledger state.
- Treat bug fix and issue implementation as composed policies over current lanes, not a generic playbook engine initially.
- Keep context/impact, verification/evidence, continuation/memory, and model tiers under their existing owners.
- Treat principles as machine-checkable policy metadata where possible, not a new prose engine.
- Keep Arena, Swarm, judge, dynamic workflow synthesis, and program orchestration disabled experiments until evaluation proves value.
- Reject always-on design, agents, TDD, broad verification, or review.

## Documentation Coverage Evidence

| Coverage surface | Current evidence |
|---|---|
| Master inventory | 18,375 lines, 621 level-1 headings, sections 0–614 indexed in `MASTER_INDEX.md` |
| Stable named intake | F001–F130, PB-U01–23, SK-U01–24, SA-U01–02, PR-U01–23 mapped in `TRACEABILITY.md` |
| Contracts | Twelve additive route/state/evaluation contracts in `CONTRACTS.md` |
| Delivery planning | Sixteen milestones in `ROADMAP.md` and milestone DAG in `DEPENDENCY_GRAPH.md` |
| Implementation detail | Source/mirror/test ownership in `IMPLEMENTATION_MAP.md`; task queue in `TASK_BREAKDOWN.md` |
| Quality and safety | Scenario/fault/conformance coverage in `TEST_MATRIX.md`; staged rollback in `MIGRATION_ROLLBACK.md` |

## Next Action

Implement only M01.1 first: define the additive resolved-route contract and compatibility tests. Do not implement the whole rigor system in that cycle. Use M01.1 tasks in `TASK_BREAKDOWN.md`, re-query exact source impact, and update this board only after source/mirror parity passes. Then proceed to shadow-only M01.2.

## Update Protocol

When a milestone begins, update this board and its stream specification. Store compact exit evidence here; detailed source history belongs in `docs/WORKLOG.md` under normal project rules. Never duplicate mutable configuration values in this status file.
