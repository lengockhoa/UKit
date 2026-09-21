# UKit pstack Capability Roadmaps

> Status: architecture baseline approved for incremental implementation
> Updated: 2026-09-22
> Source corpus: [`../uKit_pstack_Master_v6.md`](../uKit_pstack_Master_v6.md)

## Purpose

This suite turns the broad pstack research corpus into a bounded, merge-first evolution plan for UKit. It is not a pstack clone and it is not a runtime prompt. Current UKit source remains authoritative.

The target is a stronger engineering operating system for implementation, bug fixing, issue delivery, architecture, verification, and autonomous completion without slowing ordinary work.

## Governing Formula

```text
Large capability library
+ aggressive relevance filtering
+ adaptive rigor
+ fast path
+ dynamic escalation
= powerful but still fast
```

The non-negotiable policy is:

> No ceremony without evidence of need.

## Target Architecture

One resolved control-plane route owns all orchestration decisions:

```text
request + task constraint + source evidence
  -> intent and mutability
  -> preliminary execution lane
  -> rigor R0-R4 and ceremony budget
  -> bounded context and impact evidence
  -> final execution lane
  -> required / recommended / suppressed capabilities
  -> model and subagent policy
  -> execution and proportional verification
  -> evidence-backed completion or upward escalation
```

Adaptive Rigor does not become a second router. It extends the current task route and canonical execution contracts. Execution mode describes the work lane; rigor bounds the permitted ceremony and required proof.

## Documents

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — unified control plane, invariants, R0-R4, budgets, escalation, and design decisions.
- [`ADOPTION_MATRIX.md`](ADOPTION_MATRIX.md) — capability-by-capability decisions: merge, adapt, experiment, defer, or reject.
- [`ROADMAP.md`](ROADMAP.md) — dependency order, milestones, rollout waves, and program exit gates.
- [`STATUS.md`](STATUS.md) — compact implementation tracking and roadmap state.
- [`roadmaps/`](roadmaps/) — twelve implementation-ready specifications with acceptance and rollback gates.

## Roadmap Order

| ID | Roadmap | Outcome |
|---|---|---|
| R01 | Control-plane contract | One canonical resolved route schema |
| R02 | Adaptive Rigor & Fast Path | R0-R4, ceremony ceilings, safe fast path |
| R03 | Evidence-driven escalation | Runtime reclassification without restart |
| R04 | Capability policy | Required/recommended/suppressed decisions |
| R05 | Bug-fix workflow | Root-cause-first, bounded recovery |
| R06 | Issue implementation workflow | Small-to-large implementation composition |
| R07 | Verification & completion | Proportional proof and artifact-aware gates |
| R08 | Impact & architecture rigor | Conditional design, blast radius, deliberation |
| R09 | Resumable workflow state | Compact continuation and decision evidence |
| R10 | Learning & overlays | Candidate-based tuning without policy contamination |
| R11 | Evaluation & rollout | Quality, latency, cost, correction-rate guardrails |
| R12 | Advanced autonomy experiments | Arena/swarm/program orchestration behind evidence |

R01-R03 establish the foundation. R04-R07 deliver the highest daily value. R08-R10 add rigor only where justified. R11 gates promotion. R12 remains experimental until earlier stages meet measured quality and cost thresholds.

## Implementation Rule

A roadmap may begin only when its dependencies and entry gate are satisfied. Each implementation cycle must revalidate current source and, for concepts ported from pstack, recheck the current upstream implementation. The snapshot recorded in the master was observed on 2026-09-21 and must not be treated as permanently current.

No roadmap may introduce a parallel task router, validator, model-tier table, verification planner, evidence ledger, memory store, or handoff system when the current subsystem can be extended coherently.
