# Target Architecture — Adaptive UKit Control Plane

## Goal

Absorb the strongest pstack concepts into UKit's existing routing, execution, verification, evidence, continuity, and learning facilities while keeping routine edits faster than heavyweight workflows.

## Requirements

The control plane must remain engine-neutral across Claude, Codex, and OMP. It must select the smallest safe workflow, cap ceremony before skills or agents activate, escalate when new evidence changes risk, preserve current completion guarantees, and explain every expensive decision with structured evidence. Source and the local index remain truth; this document defines the intended contract, not runtime behavior that already exists.

## Existing Foundation

UKit already has a seven-lane execution ladder in `src/core/executionContracts.js`: `tiny-fix`, `local-fix`, `local-build`, `find-cause`, `shared-edit`, `map-impact`, and `review-release`. `src/index/taskRouting.js` already scores edit certainty, investigation need, blast radius, verification burden, ambiguity, and shared risk. It caps active skills, resolves bounded context, produces route and continuation state, and avoids fabricated mutation debt for informational requests. `src/index/verificationPlan.js` already prefers related and impact tests before broad commands. Runtime config already owns model tiers, bounded escalation, memory, learning candidates, Safe Patch, and narrow subagent policy.

Therefore the design extends these surfaces. It does not replace them.

## Unified Route Contract

The router should eventually return one `ResolvedTaskRoute` object. Field names below are proposed contracts and may be refined during M01.1, but their ownership must remain singular.

```js
{
  routeVersion: 1,
  intent: { kind, mutability, goal, doneConditions },
  target: { files, symbols, confidence },
  execution: {
    mode,                 // one of the canonical seven lanes
    rigor,                // R0-R4
    phase,
    contractVersion,
    modelTier,
  },
  evidence: {
    observations,
    riskSignals,
    activationReasons,
    suppressionReasons,
    completionRequirements,
  },
  ceremonyBudget: {
    policyVersion,
    rigor,
    limits,
    consumed,
    exceptions,
  },
  capabilityPolicy: {
    policyVersion,
    required,
    recommended,
    suppressed,
    activeSkillIds,
  },
  contextPlan,
  verificationPlan,
  escalation: {
    current: { mode, rigor },
    ceiling,
    triggers,
    history,              // C05 EscalationEvent entries
  },
  completion,
  continuation,
}
```

This is the compact architectural view of the canonical C01-C05 schemas in [`CONTRACTS.md`](CONTRACTS.md). Companion stream examples must use the same vocabulary or explicitly identify a compatibility projection; they do not define alternative contracts.

The route object must be compactable. Runtime state stores identifiers, reasons, bounded evidence, and receipts rather than full prompts or the 18k-line research corpus.

## Execution Mode and Rigor Are Different Dimensions

Execution mode answers: what kind of work and completion contract applies? Rigor answers: how much context, deliberation, verification, review, and delegation may this run consume?

The default mapping is a starting prior, not a hard lookup.

| Existing execution mode | Default rigor | Typical use |
|---|---:|---|
| `tiny-fix` | R0 | Clear reversible single-target edit |
| `local-fix` | R1 | Small bounded local change |
| `local-build` | R2 | Normal implementation |
| `find-cause` | R2 | Root-cause investigation; may rise after evidence |
| `shared-edit` | R3 | Shared runtime, template, adapter, or state change |
| `map-impact` | R3 | Impact-first work with uncertain breadth |
| `review-release` | R3 | Evidence-oriented review; R4 for critical release/security |

`informational` is an `intent.kind`, not an eighth execution mode. It receives R0 cost semantics and no mutation completion contract; compatibility output may still expose the router's existing informational result until M01.1 normalizes consumers.

A mode can carry a higher rigor. For example, a small-looking `local-fix` becomes R3 when source evidence reveals a public contract or shared token. A `review-release` can remain R2 for a bounded local diff or become R4 for a security-sensitive release. The route object records both; no second router resolves them independently.

## Rigor Levels

### R0 — Fast Path

Use when the target is explicit, the change is tiny and reversible, no shared/public/schema/security signal exists, and verification can be a sanity check or a directly related test.

```text
Locate -> Edit -> Targeted Verify -> Done
```

No design phase, broad docs, impact traversal, subagent, smart judge, or unrelated review is allowed without escalation evidence.

### R1 — Bounded Local

Use for a bounded local change, commonly one or two files, with an established pattern and low behavioral uncertainty. File count is only evidence, not a classifier: a two-file feature with a new behavior contract remains R2. Permit one bounded context pull, direct implementation, and targeted verification. Delegation is suppressed by default.

### R2 — Standard Engineering

Use for normal feature work and ordinary root-cause debugging. Permit related context, a standard workflow, targeted tests, and bounded fallback verification. One specialist lane may activate when evidence supports it.

### R3 — Complex or Shared

Use for shared runtime, multi-module effects, migrations, meaningful architecture choices, cross-engine behavior, or repeated failures. Require impact evidence, stronger verification, and review proportional to the discovered surface. Parallel read-only lanes may be useful; shared writes remain serialized.

### R4 — High Risk

Use sparingly for auth/security, destructive migration, data-loss potential, breaking public contracts, production-critical release, foundational architecture, or unresolved repeated failures with wide impact. Permit contested design, smart review, rollback proof, and stronger artifact/runtime evidence. R4 is not triggered by task length alone.

## Ceremony Budget

A ceremony budget is a ceiling, not a checklist. Unused allowance must not be consumed merely because it exists.

| Rigor | Workflow steps | Context pulls | Tool-call class | Subagents | Smart calls | Design | Verification | Review |
|---|---:|---:|---|---:|---:|---|---|---|
| R0 | 2-3 | 0-1 | tiny | 0 | 0 | none | sanity/targeted | none |
| R1 | 3-5 | 1 | small | 0 | 0 | none/quick note | targeted | only on signal |
| R2 | 5-8 | 1-2 | standard | 0-1 | 0-1 | established pattern or D1 | targeted + bounded fallback | focused |
| R3 | 8-14 | 2-3 | expanded | 1-3 | 0-2 | D1-D2, D3 only with alternatives | impact + targeted + broaden on risk | independent diff/contract |
| R4 | bounded plan | evidence-driven | explicit high-risk budget | 2-4 | 1-3 | D2-D4 | full relevant matrix + runtime/artifact evidence | adversarial/judge |

The table is an evaluation hypothesis, not a second source of runtime constants. M01 must reconcile it with current `orchestration.contracts`, `subagents.decisionPolicy.stepBudgets`, code-intelligence/context budgets, and escalation settings (the deleted advisor knobs are not inputs). The canonical resolved budget is compiled from those existing owners; redundant legacy knobs are migrated or deprecated rather than allowed to disagree.

Exact numeric defaults are intentionally finalized through M01 shadow data and M05 evaluation. Runtime config should own them once measured. Documentation must point to keys rather than duplicate changing values. “Workflow steps” count semantic policy/workflow transitions; Fast Path locate work and compact receipt emission are operations, so the four visible Fast Path labels do not imply four workflow phases.

Budgets constrain: workflow transitions, context retrieval, tool calls, subagent fan-out, smart-tier calls, design depth, verification depth, review depth, context cost, and evidence cost. Hard safety constraints may exceed a soft budget, but the route must record the triggering evidence and the exception.

## Activation Evidence and Suppression

Every optional expensive capability implements the same decision protocol:

```text
candidate -> evidence predicate -> budget check -> activate or suppress -> record reason
```

Examples:

| Capability | Sufficient activation evidence | Typical suppression reason |
|---|---|---|
| Impact analysis | Shared abstraction, public API, unknown callers, mirror relation | Explicit local target and no shared edges |
| Design phase | New boundary/state/interface, no precedent, competing plausible designs | Strong existing analog and reversible local change |
| Arena | Multiple materially different viable architectures with consequential trade-offs | One established pattern or cosmetic choice |
| Swarm | Three or more independent fact-finding lanes or broad intermittent fault | Small local scope or overlapping write set |
| TDD-first | Behavior contract is testable and regression risk warrants red-green loop | Pure docs/config label or absent test harness |
| Smart review | High-risk invariant, contested decision, release/security gate | Normal local change with targeted green evidence |
| Broad verification | Wide impact, migration, release, targeted failure, or shared state | Relevant targeted checks pass and no widening signal |
| Subagent | Isolation or parallel information gain exceeds coordination cost | One-to-three-file direct work |

The route must expose `required`, `recommended`, and `suppressed` capability decisions with stable reason codes. Suppression is a positive result, not missing work.

## Dynamic Escalation

Classification occurs twice: a cheap preliminary pass before skill activation and an evidence-enriched resolution after bounded context. During execution, new receipts may trigger another monotonic escalation.

Canonical upward signals include a target resolving to a shared abstraction, public API or schema change, migration/rollback requirement, auth or sensitive-data path, generated/source mirror, unexpectedly wide diff, multiple affected modules, missing established pattern, targeted verification failure, flaky/race evidence, repeated unsuccessful fix loop, irreversible command, or contradiction between route assumptions and source.

The transition protocol is:

```text
observe evidence
-> append structured receipt
-> recompute affected risk dimensions only
-> raise rigor and/or execution lane
-> invalidate incompatible cached plans
-> compile the new remaining budget
-> continue from current state
```

Escalation must not restart completed safe work. Automatic de-escalation within the same mutating run is forbidden because it can discard discovered risk. A later independent task may classify lower. R4 remains bounded by the existing finite recovery and stop policy.

## Playbooks Become Internal Workflow Policies

Pstack's named playbooks should not become 23 public commands. UKit initially needs two high-value composed workflows: bug fix and issue implementation. Other names become route presets, internal blocks, or capability predicates. A lightweight playbook intermediate form may be introduced only after these two workflows prove that composition materially reduces duplication.

The initial workflow vocabulary should reuse existing state:

```text
locate
understand-bounded
form-hypothesis
challenge-if-needed
edit
verify-targeted
verify-impact
review-if-triggered
record-evidence
complete-or-escalate
```

Static workflow definitions compile into the same execution contract. They never bypass task routing, permissions, Safe Patch, verification, or completion gates.

## Design Rigor Is Nested Under Task Rigor

The master proposes D0-D4 design rigor. UKit should preserve the behavior but not build an independent Design Router. Task rigor sets a maximum design depth; novelty and alternative-solution evidence select the actual depth.

| Task rigor | Default design ceiling |
|---|---|
| R0 | D0 |
| R1 | D0-D1 |
| R2 | D0-D1; D2 on evidence |
| R3 | D1-D2; D3 on competing designs |
| R4 | D2-D4 |

Arena, challenge, and adversarial review are modes in one Design & Deliberation capability, not separate top-level subsystems.

## Verification and Completion

Verification planning remains in `verificationPlan.js`; rigor supplies depth constraints and escalation rules. Targeted checks run first. Broader checks activate on shared/impact evidence, targeted failure, release requirements, or missing direct coverage. UI, runtime, migration, and packaging work require real artifact evidence when build success alone cannot establish the outcome.

Completion remains evidence-based. Required receipts are compiled from execution mode, rigor, task invariants, and discovered impact. A claim is permitted only when the route's completion predicate is satisfied. Informational and delivery-only tasks must not acquire fabricated write debt.

## Model and Agent Routing

Keep the existing stable roles: `lite`, `code`, `smart`, plus orthogonal `vision`. Provider identity never enters policy. Rigor limits expensive calls; it does not directly bind one model forever. A code-tier task can request a smart challenge only when activation evidence and budget allow it. OMP role mappings remain `smol`, `default`, `slow`, and `vision`; adapters translate the same resolved route.

After M01-M05 stabilize those owners, M07 adds one provider-neutral `unic-decision` Decision Agent. It becomes the mandatory gateway for consequential nondeterministic policy, including lane, execution model, reasoning effort, rigor, capability, workflow, verification, review, continuation, and learning choices. It is orthogonal to generation tiers and never writes code. Existing owners deterministically shortlist supported choices, enforce risk/safety/completion floors, and commit the validated result.

## Decision Agent, Preflight, and Cache Epochs

Every execution lane begins with one atomic Decision Agent preflight. The minimum bundle contains the canonical lane, execution model role, host-supported reasoning effort, rigor, active capabilities, verification posture, and decision lease. No lane opens from a partially updated bundle. If the endpoint is unavailable, the owner uses the versioned deterministic baseline or blocks when no safe baseline exists.

The portable effort set is `low`, `medium`, `high`, and `max`; adapters may map verified host-native values but may not invent support. The agent chooses the lowest effort sufficient for the next unresolved work and leases that choice for a bounded 1/2/5/10-style number of generations or semantic steps. New user input, a tool/check failure, model/lane/manual change, risk-floor change, contradictory evidence, source/config revision, or phase transition invalidates the lease.

Lane, model, and initial effort are resolved before a cache epoch begins. Cache-sensitive fields remain frozen inside that epoch unless the host exposes a tested native update that preserves prefix identity. A non-proven lane/model/effort change closes the epoch and requires a fresh preflight; it is never called cache-preserving. Prefix-preservation tests do not prove cache-hit rate or savings.

Application uses `decide -> validate -> apply -> capture fresh host context -> acknowledge -> record`. Only the acknowledgement proves that the selected lane/model/effort became active. One Decision Agent owner per task/turn prevents overlapping writers. Typed response `tool_calls` are final answer data, never executable tools and never tool-result continuations. Full protocol: [`UNIC_DECISION_SPEC.md`](UNIC_DECISION_SPEC.md).

## Scope and Learning

Current project runtime under `.ukit/storage/` remains authoritative for mutable project/session state. User/project/machine/session scope expansion is deferred until a concrete cross-project requirement exists. Learning produces candidates and overlays, never immediate mutation of stable routing or verification. Promotion requires repeated evidence, evaluation, conflict detection, and approval appropriate to scope.

## Alternatives Considered

A parallel Adaptive Rigor router was rejected because it can disagree with `taskRouting.js`, duplicate risk scoring, and revive the stale parallel-router problem already removed from UKit. A rigid one-to-one mapping from execution mode to rigor was rejected because bug investigation, review, and local edits can reveal very different risk. Always-on comprehensive pstack workflows were rejected because they violate the fast path and the user's latency objective. Copying upstream commands and skills was rejected because it increases public surface and maintenance without adding behavior. A full PBIR engine in the first phase was rejected because two concrete workflows can validate composition with much lower risk.

## Architectural Invariants

There is one canonical execution contract table. There is one resolved route per task. There is one active Decision Agent owner per task/turn and one mandatory preflight before lane entry after M07 is enabled. The agent selects only among hard-safe candidates and cannot decide its own bootstrap call. Optional ceremony requires structured activation evidence. Rigor can rise on new evidence but does not silently fall during a mutating run. A large registry produces a tiny active set. Cache-sensitive changes occur before an epoch or through a verified native cache-safe update. Shared writes are serialized. Stable policy is provider-neutral. Learning is advisory until promoted. Research documents are retrieved selectively and never injected wholesale. Source and verification receipts outrank prose assumptions.

## Primary Risks and Mitigations

The first risk is classifier false negatives that keep dangerous work on Fast Path. Mitigation: conservative hard signals, a second evidence-enriched pass, monotonic escalation, and behavioral fixtures. The second is classifier false positives that recreate ceremony bloat. Mitigation: explicit suppression receipts, budget telemetry, fast-path benchmarks, and correction-rate evaluation. The third is contract drift across source and installed mirrors. Mitigation: extend the canonical table and current consistency tests before adding adapter-specific behavior.

## Concrete Ownership Map

To prevent this architecture from turning into a second stack, implementation is constrained to the following ownership map:

| Concern | Canonical existing owner | Permitted extension | Forbidden duplicate |
|---|---|---|---|
| Execution lane, rigor, budget | `src/core/executionContracts.js` | additive contract metadata and validators | separate rigor/playbook contract table |
| Task decision and capability policy | `src/index/taskRouting.js` | preliminary/final resolution in one exported pipeline | parallel Adaptive Rigor or Design Router |
| Context, precedent, blast radius | current resolver and impact modules | new source-backed evidence signals | separate code-understanding/impact engine |
| Verification plan | `src/index/verificationPlan.js` | depth, artifact checks, escalation triggers | second verifier/planner |
| Completion, receipts, recovery | current execution ledger/stop runtime | new evidence types and transition reducer | separate evidence database or retry loop |
| Model and agents | current model tiers/subagent policy | evidence-gated modes, host capability map, reasoning effort and budget checks | pstack-specific model router |
| AI policy decision | each existing owner plus thin shared M07 Decision Agent adapter | typed preflight/checkpoints, lease/cache/application receipts | second router, safety owner, or completion authority |
| Continuation and handoff | current route/continuation/compact/handoff state | versioned compact workflow fields | new session-state store |
| Memory and learning | `src/core/memory/*` plus current candidate policy | observations and delta overlays | automatic self-modifying learning engine |
| Evaluation | current Vitest/consistency/diagnostic suites | representative behavioral corpus | standalone benchmark product initially |

New files are allowed only as cohesive policy helpers consumed by these owners. They do not acquire independent configuration, risk scoring, model mapping, verification, completion, or persistence.

## Final Consolidation

The implementation program is intentionally reduced to seven streams: unified route/rigor, daily bug and issue workflows, verification/evidence/conditional design, continuity/safe learning, evaluation/rollout, optional advanced experiments, and the post-core UNIC Decision Agent. These streams contain twenty small milestones, preserving incremental delivery without exposing twenty competing subsystems. M07 centralizes AI policy selection while leaving route, safety, verification, completion, and persistence authority in current owners. See [`ROADMAP.md`](ROADMAP.md) for order, [`CONTRACTS.md`](CONTRACTS.md) for schemas, [`UNIC_DECISION_SPEC.md`](UNIC_DECISION_SPEC.md) for the Decision Agent protocol, [`DEPENDENCY_GRAPH.md`](DEPENDENCY_GRAPH.md) for dependencies, and `roadmaps/` for stream contracts.
