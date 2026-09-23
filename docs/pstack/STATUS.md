# pstack Integration Status

> Updated: 2026-09-23
> Tracking scope: only `docs/pstack/`
> Runtime truth: current UKit source and tests

## Current State

The broad pstack intake has been reduced to seven merge-first streams and twenty incremental milestones. M01–M05 define and evaluate the deterministic core, M06 contains optional experiments, and the user-directed post-core M07 specifies a project-wide UNIC Decision Agent. The controlled-expansion documentation covers all 202 stable named master items plus the separately labeled M07 extension, with contracts, dependencies, file-level surfaces, tests, migration/rollback, and implementation tasks. No runtime implementation from these roadmaps has begun.

The master records pstack snapshot `0.15.2`, observed on 2026-09-21. Astra-Ares was reviewed on 2026-09-22 as a bounded design reference for pre-generation effort/lease decisions, invalidation, application acknowledgement, and ownership; UKit does not depend on or copy its patched-Codex architecture. Every implementation stream must revalidate current upstream and endpoint/host assumptions before adapting behavior.

## Program Board

| Stream | Status | Milestones | Existing owners | Exit evidence |
|---|---|---:|---|---|
| M01 Unified route, rigor, Fast Path | In progress | 1.1-1.4 | execution contracts, task router, runtime config, mirrors | parity, golden classification, Fast Path, escalation tests |
| M02 Bug fix and issue implementation | Planned | 2.1-2.3 | router, triage, resolver, impact, workflow policy | capability, bug-scenario, issue-scope fixtures |
| M03 Verification, evidence, conditional design | Planned | 3.1-3.3 | verification plan, impact, ledger, model/review policy | artifact, precedent/novelty, design-depth tests |
| M04 Continuity and safe learning | Planned | 4.1-4.2 | continuation, ledger, handoff, memory/learning | resume, invalidation, scope/promotion tests |
| M05 Evaluation and cross-engine rollout | Planned | 5.1-5.2 | tests, diagnostics, adapter parity | baseline comparison and engine conformance |
| M06 Advanced experiments | Deferred | 6.1-6.2 | existing orchestrator and model tiers | measured net gain or explicit rejection |
| M07 Project-wide UNIC Decision Agent | Planned | 7.1-7.4 | current policy owners plus thin typed adapter and host adapters | catalog coverage, preflight ordering, host acknowledgement, outage/rollback and cross-engine conformance |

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
- Keep Arena, Swarm, multi-candidate smart judge, dynamic workflow synthesis, and program orchestration disabled M06 experiments until evaluation proves value.
- Add M07 only after the deterministic M01–M05 core: every enabled lane gets one atomic Decision Agent preflight, and later consequential AI choices use registered checkpoints.
- Let existing owners derive candidates and enforce hard constraints; the Decision Agent cannot invent options or bypass safety, permissions, verification, completion, retry, write-ownership, or release rules.
- Select portable reasoning effort (`low`, `medium`, `high`, `max`) before the cache epoch; change it mid-epoch only through a host-proven native cache-safe update.
- Treat decision leases as bounded optimizations and returned `tool_calls` as final answer data, never executable calls or inputs to a tool-result loop.
- Reject always-on design, agents, TDD, broad verification, or review.

## Documentation Coverage Evidence

| Coverage surface | Current evidence |
|---|---|
| Master inventory | 18,375 lines, 621 level-1 headings, sections 0–614 indexed in `MASTER_INDEX.md` |
| Stable named intake | F001–F130, PB-U01–23, SK-U01–24, SA-U01–02, PR-U01–23 mapped in `TRACEABILITY.md` |
| Contracts | Seventeen additive route/state/evaluation/decision contracts in `CONTRACTS.md` |
| Delivery planning | Twenty milestones in `ROADMAP.md` and milestone DAG in `DEPENDENCY_GRAPH.md` |
| Implementation detail | Source/mirror/test ownership in `IMPLEMENTATION_MAP.md`; task queue in `TASK_BREAKDOWN.md` |
| Quality and safety | Scenario/fault/conformance coverage in `TEST_MATRIX.md`; staged rollback in `MIGRATION_ROLLBACK.md` |
| M07 extension | Normative protocol in `UNIC_DECISION_SPEC.md`, dedicated roadmap in `roadmaps/M07-unic-decision-plane.md`, and post-master traceability kept separate from the 202-row totals |

## Next Action

**Reshaped 2026-09-23** per [`V3_RESHAPE.md`](V3_RESHAPE.md): the 20-milestone program is superseded by a 6-milestone core + cross-cutting mechanics. M07 Decision Agent is replaced by a deterministic decision table (decision table v2); R0–R4 collapses to `riskFloor`; C02-consumed/C03-graph/C05-invalidation/C13–C17 are cut. Ready-to-implement specs: `SPEC-playbook-todo.md`, `SPEC-principle-index.md`, `SPEC-typed-verdicts.md`, `SPEC-model-roles.md`, `SPEC-decision-log.md`.

M01.1 is implemented (2026-09-23): additive `ResolvedTaskRoute` v1 behind `routing.routeSchema.stage` (default `off` = byte-identical legacy route), validator + compact whitelist in `src/index/taskRouting.js` mirrored in `template_project/.claude/ukit/index/route-task.mjs`, 29 new contract tests + parity coverage green (121 route/contract tests, 79 config/liveness tests). Next: implement the v3 specs in order — playbook-todo + principle-index + model-roles (route-side), typed-verdicts (ledger), decision-log (ledger).

## Update Protocol

When a milestone begins, update this board and its stream specification. Store compact exit evidence here; detailed source history belongs in `docs/WORKLOG.md` under normal project rules. Never duplicate mutable configuration values in this status file.
