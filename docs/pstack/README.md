# UKit Evolution Roadmaps — Selected pstack Capabilities

> Status: merge-first architecture baseline
> Updated: 2026-09-22
> Research source: [`uKit_pstack_Master_v6.md`](uKit_pstack_Master_v6.md)

## Purpose

This suite selects useful pstack ideas and merges them into UKit’s current owners. It does not create a pstack clone, a second control plane, or a catalog of new public commands. The master document remains a research corpus; current UKit source remains authoritative.

The target is simple:

```text
large capability library
+ aggressive relevance filtering
+ adaptive rigor
+ fast path
+ evidence-driven escalation
= more capable UKit without slower daily work
```

The governing rule is:

> No ceremony without evidence of need.

## One Architecture, Not Many Proposals

All accepted ideas map into five existing ownership areas:

| Existing owner | Capabilities merged into it |
|---|---|
| Task routing + execution contracts | R0-R4, ceremony budget, Fast Path, capability activation/suppression, model/subagent limits |
| Context + impact | bounded understanding, analog/precedent detection, blast radius, architecture signals |
| Verification + execution ledger | proportional verification, artifact evidence, completion predicates, escalation receipts |
| Continuation + memory/learning | workflow phase, hypotheses/decisions, handoff, candidate overlays |
| Tests + diagnostics | behavioral evaluation, cost/latency guardrails, cross-engine conformance |

“Bug fix,” “issue implementation,” “architect,” “Arena,” “Swarm,” and similar pstack concepts are workflow policies or conditional modes inside these owners. They are not new top-level engines.

## Control Flow

```text
request
  -> existing task router resolves intent and preliminary lane
  -> execution contract adds rigor and ceremony ceiling
  -> bounded context supplies evidence
  -> same route is finalized
  -> only relevant capabilities activate
  -> execute, verify, complete or escalate
```

Execution mode answers what kind of work is happening. Rigor answers how much ceremony and proof that work may consume. Both live in one resolved route object.

## Documents

- [`uKit_pstack_Master_v6.md`](uKit_pstack_Master_v6.md) — full 18k-line research corpus; never a runtime prompt.
- [`MASTER_INDEX.md`](MASTER_INDEX.md) — exhaustive level-1 section inventory and part-level disposition.
- [`TRACEABILITY.md`](TRACEABILITY.md) — one decision/destination/gate for all F001–F130, 23 playbooks, 24 skills, 2 subagents, and 23 principles.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — merged target contract, ownership map, and invariants.
- [`CONTRACTS.md`](CONTRACTS.md) — route, budget, capability, evidence, workflow, continuation, learning, and evaluation schemas.
- [`ADOPTION_MATRIX.md`](ADOPTION_MATRIX.md) — consolidated keep/merge/adapt/experiment/defer/reject decisions.
- [`ROADMAP.md`](ROADMAP.md) — six implementation streams and sixteen incremental milestones.
- [`DEPENDENCY_GRAPH.md`](DEPENDENCY_GRAPH.md) — milestone DAG, critical paths, and safe parallel boundaries.
- [`IMPLEMENTATION_MAP.md`](IMPLEMENTATION_MAP.md) — expected source/mirror/test changes file by file.
- [`TEST_MATRIX.md`](TEST_MATRIX.md) — rigor, escalation, workflow, artifact, state, fault, and cross-engine coverage.
- [`MIGRATION_ROLLBACK.md`](MIGRATION_ROLLBACK.md) — staged compatibility, schema/config migration, promotion, and rollback.
- [`TASK_BREAKDOWN.md`](TASK_BREAKDOWN.md) — implementation queue for all sixteen milestones.
- [`STATUS.md`](STATUS.md) — compact program status and next action.
- [`roadmaps/`](roadmaps/) — stream-level specifications and boundaries.

## Six Implementation Streams

| ID | Stream | Existing owners extended |
|---|---|---|
| M01 | Unified Route, Adaptive Rigor & Fast Path | execution contracts, task routing, route mirrors |
| M02 | Bug Fix & Issue Implementation | task routing, triage, context resolver, workflow policy |
| M03 | Verification, Evidence & Conditional Design | verification plan, impact context, ledger, review policy |
| M04 | Continuity & Safe Learning | continuation, execution ledger, memory and learning candidates |
| M05 | Evaluation & Cross-Engine Rollout | tests, diagnostics, adapter parity |
| M06 | Advanced Capability Experiments | existing orchestrator/model tiers behind gates only |

M01-M03 deliver the new daily UKit. M04 preserves continuity and enables safe improvement. M05 decides whether behavior is promoted. M06 is not part of the default runtime unless experiments prove net value.

## Implementation Rule

Each stream is divided into small milestones that produce a usable, verifiable improvement. Before implementing a milestone, revalidate current UKit source and any upstream pstack concept it uses. The master records an upstream snapshot observed on 2026-09-21; it is not a permanent API contract.

No milestone may add a parallel router, validator, playbook engine, principle engine, verification engine, evidence store, model-tier table, memory store, or handoff system when an existing owner can absorb the behavior.
