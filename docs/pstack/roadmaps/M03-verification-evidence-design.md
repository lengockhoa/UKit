# M03 — Verification, Evidence & Conditional Design

## Objective and User Value

Strengthen proof and architecture work only where the resolved route shows need. A tiny edit receives a targeted sanity check; UI, runtime, migration, security, shared, or architecture work receives evidence appropriate to the outcome.

## Existing Owner and Baseline

`src/index/verificationPlan.js` already derives docs-only, targeted-test, impact-test, and broader verification modes and prefers related tests. Impact catalog/context already identify shared and mirror risks. Execution contracts and the installed execution ledger already carry completion requirements. Model tiers and sidecar review already exist.

M03 enriches these owners. It does not introduce a second Verification Engine, Evidence Store, Design Router, or Review Engine.

## Scope

M03 makes verification depth rigor-aware, adds artifact/evidence classes and completion predicates, extends precedent/novelty evidence, and adds D0-D4 conditional design depth under the task-rigor ceiling. It reuses architect, reviewer, smart, and impact capabilities through M02 policy.

It does not enable Arena or Swarm by default, create a principle prose registry, or persist long-lived decisions beyond current run state.

## Entry Gate

M01 rigor/budget/escalation and M02 capability/workflow contracts are stable. Existing verification, impact, completion, and review tests pass. Current upstream verification/design concepts are revalidated.

## Verification Contract

The current plan gains depth and evidence classes:

```js
{
  planVersion: 1,
  mode,
  depth: 'sanity' | 'targeted' | 'impact' | 'broad-relevant' | 'release-critical',
  requiredEvidence: [],
  recommendedEvidence: [],
  primaryChecks: [],
  fallbackChecks: [],
  artifactChecks: [],
  escalationTriggers: [],
  stopConditions: [],
}
```

Rigor is a ceiling and risk floor, not a command count. Related checks run first. Fallbacks run when shared/impact evidence, targeted failure, missing direct coverage, release policy, or an invariant requires them. A passing targeted check can complete a local task when no widening evidence exists.

Evidence classes include source/write receipt, unit/integration test, static analysis, impact/mirror consistency, runtime reproduction, UI/browser observation, generated/package artifact, migration forward/rollback, performance measurement, security invariant, and review finding resolution. Commands are receipts only when their exit/result and relevant target are recorded.

## Completion Predicate

Completion requirements are compiled from existing execution mode, rigor, task invariants, discovered impact, artifact class, and explicit user constraints. The predicate is conjunctive only for required evidence; recommended evidence does not block completion.

Examples: a local text edit needs write plus targeted/sanity evidence; a shared mirror change needs write, mirror consistency, and relevant verification; a UI behavior change needs runtime/UI observation when build output cannot prove appearance; a migration needs forward/rollback or an explicitly justified irreversible plan; a security-sensitive change needs invariant-focused verification and review. Informational and delivery-only routes remain exempt from mutation evidence.

## Precedent and Novelty Evidence

The context/impact layer should emit source-backed signals:

- `established-precedent`: a high-confidence analog with the same ownership and behavior pattern.
- `new-boundary`: new module/service/adapter ownership.
- `new-state-model`: new lifecycle, concurrency, or persistence state.
- `new-interface`: public API, schema, protocol, CLI contract, or cross-engine surface.
- `new-persistence`: new store or migration semantics.
- `competing-designs`: at least two materially different viable approaches with consequential trade-offs.
- `no-precedent-found`: bounded search found no safe analog.

A keyword can nominate a signal but cannot establish it. Source/index evidence confirms it.

## Conditional Design Contract

Design depth is part of the resolved route:

| Depth | Behavior |
|---|---|
| D0 | No separate design phase; follow local evidence/precedent |
| D1 | One concise design and trade-off check |
| D2 | Design plus independent challenge and revision |
| D3 | Multiple candidates plus judge; experimental until M06 gate |
| D4 | Assumption challenge, candidates, adversarial review, design contract, final review; R4 only |

Task rigor sets the maximum by default: R0→D0, R1→D0/D1, R2→D0/D1 with D2 on evidence, R3→D1/D2 with D3 only on competing designs, R4→D2-D4. Established precedent lowers actual depth. New boundaries/interfaces/state raise it. Multiple consequential alternatives are mandatory for D3. D4 additionally requires high-risk evidence.

“Challenge assumptions” and “adversarial review” are separate modes. The first tests problem framing before design; the second tests a candidate design or implementation. They use existing specialist/model roles and M02 capability policy.

## Review Policy

Review is evidence-driven. Focused review can activate for a risky invariant, shared/public contract, repeated failed fix, security/release gate, or unexpected broad diff. Review findings are not automatically accepted; each finding receives evidence and applicability status. Non-blocking sidecar behavior remains for ordinary eligible diffs, while blocking review requires an explicit R4 or project constraint.

## Non-Functional Requirements

Verification remains targeted-first, deterministic from project scripts/context, and provider-neutral. Required evidence cannot be suppressed by budget; the route escalates or reports a genuine blocker. Model-visible receipts stay concise. No test command is fabricated when the project lacks one. Design work must not run on Fast Path.

## Source and Test Surfaces

Primary likely owners are `verificationPlan.js`, impact catalog/context, execution contracts, completion/ledger runtime, task route evidence, Safe Patch delta receipts, model/subagent review policy, and related consistency mirrors. Tests should cover verification plans, route completion, impact mapping, installed ledger behavior, and behavioral scenarios. Reconfirm exact files via index before implementation.

## Implementation Slices

### 3.1 Verification depth and artifact classes

Add depth/evidence metadata to the current plan, map current modes compatibly, introduce artifact detectors incrementally, and compile required evidence into completion state. Start in advisory/shadow mode, then enforce seeded artifact classes.

### 3.2 Precedent and novelty

Reuse analog and impact retrieval to emit confidence-scored signals. Add bounded negative result semantics (`no-precedent-found` only after a defined search). Feed signals into M01 escalation and M02 capabilities.

### 3.3 Design and review depth

Add D0-D4 fields and predicates to the route policy, first supporting D0-D2 using existing architect/reviewer lanes. Keep D3/D4 candidate fan-out disabled until M06; D4 can initially mean stronger challenge/review without Arena. Add finding disposition receipts.

## Verification Plan

Table-driven tests cover docs, tiny code, local behavior, shared abstraction, source-template mirror, UI behavior, runtime/hook, generated package, migration, security, performance, and release. Verify primary-before-fallback order and escalation after failure.

Design fixtures cover strong analog, no analog, new API, new state machine, cross-engine adapter, two competing architectures, and vague “make it scalable” wording with no source evidence. The last must not activate deep design solely from wording.

Negative requirements include: build alone cannot complete UI behavior; a green unrelated suite is not relevant evidence; a review comment without evidence does not block; D3 cannot activate without competing designs; R0 cannot activate a design phase.

## Acceptance Criteria

- Verification depth is compiled by the existing planner.
- Completion requirements reflect actual task/artifact risk.
- Targeted-first behavior remains the default.
- Missing project commands produce honest notes/fallbacks, not false evidence.
- Source-backed precedent suppresses unnecessary design.
- Novel boundaries/interfaces/state raise design depth within rigor limits.
- Review findings are evidence-weighted, not automatically accepted.
- No parallel verification, evidence, design, or review subsystem is created.

## Rollout and Rollback

Add metadata first, then enforce one artifact class at a time. Keep D0-D2 enabled before any multi-candidate modes. Feature flags can restore current completion and review behavior while preserving additive receipts. Artifact requirements must have per-class rollback, not one all-or-nothing switch.

## Risks

Artifact detection may over-require tools unavailable on a machine; mitigate with capability negotiation and explicit blocked/fallback outcomes. Novelty detection may mistake missing index data for novelty; distinguish “not found” from “index unavailable.” Strong completion predicates may deadlock when no test harness exists; allow evidence-equivalent manual/runtime receipts or an explicit uncertainty result, never fabricated success.

## Companion Implementation References

Use [`../CONTRACTS.md`](../CONTRACTS.md) for C04 and C06 evidence, verification, and completion contracts; [`../IMPLEMENTATION_MAP.md`](../IMPLEMENTATION_MAP.md) for M03 ownership; [`../TEST_MATRIX.md`](../TEST_MATRIX.md) for artifact, novelty, design, and review coverage; [`../MIGRATION_ROLLBACK.md`](../MIGRATION_ROLLBACK.md) for per-artifact rollback; and [`../TASK_BREAKDOWN.md`](../TASK_BREAKDOWN.md) for M03.1-M03.3 tasks. Ordering and prerequisites are authoritative in [`../DEPENDENCY_GRAPH.md`](../DEPENDENCY_GRAPH.md).

## Deferred

Cross-session decision history belongs to M04. Promotion thresholds and performance comparison belong to M05. Arena, Swarm, and smart judge experiments belong to M06.
