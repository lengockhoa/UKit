# Consolidated Program Roadmap

> Superseded by V3_RESHAPE.md (2026-09-23); kept as design reference — milestone status lives in STATUS.md.

## Strategy

The program has seven implementation streams, not a new subsystem for every pstack idea. It contains twenty incremental milestones so work can ship in small, trackable cycles. M01-M05 establish and evaluate the deterministic core; M07 then adds a project-wide Decision Agent for all consequential AI policy; M06 remains optional experimentation. Every milestone modifies an existing owner or adds a thin adapter/policy consumed by that owner. Detailed dependencies, contracts, file surfaces, tests, migration, and implementation tasks live in the companion documents linked below.

```text
M01 Unified route and rigor
  -> M02 daily workflows
  -> M03 verification and conditional design
  -> M04 continuity and learning
  -> M05 integrated evaluation
       -> M07 project-wide Decision Agent
  -> M06 optional experiments (independent after its existing gates)
```

Evaluation fixtures begin in the first milestone even though integrated promotion happens in M05.

## M01 — Unified Route, Adaptive Rigor & Fast Path

**Existing owners:** `src/core/executionContracts.js`, `src/index/taskRouting.js`, `src/core/runtimeConfig.js`, installed route mirrors and consistency tests.

**Outcome:** one resolved route contains the existing execution lane plus R0-R4, a ceremony ceiling, activation/suppression evidence, and dynamic escalation state.

### Milestone M01.1 — Versioned resolved-route contract

Add an additive route schema around existing fields; preserve all current mode, informational, completion, and tier behavior. Lock source/mirror parity and compatibility before changing defaults.

**Usable improvement:** stable diagnostics and a single extension surface.

**Exit gate:** existing routing suite passes; old consumers work; source and installed helper emit equivalent compact fields.

### Milestone M01.2 — R0-R4 and ceremony budget in shadow mode

Reconcile existing contract, subagent step, code-context, advisor-call, and escalation budgets into one compiled ceremony ceiling. Derive rigor from existing scores plus hard risk signals. Produce budget and redacted reason codes but do not alter execution. Compare classifications against golden fixtures.

**Usable improvement:** maintainers can inspect over- and under-classification safely.

**Exit gate:** all seeded security/schema/shared/public-contract tasks classify above Fast Path; representative tiny edits remain R0/R1.

### Milestone M01.3 — Fast Path enforcement

For R0/R1, suppress unrelated context, design, impact, subagents, smart calls, broad review, and broad verification. Use `Locate -> Edit -> Targeted Verify -> Done` through existing tiny/local lanes.

**Usable improvement:** immediate reduction in ceremony for daily edits.

**Exit gate:** fast-path fixtures show no heavyweight activation and retain required write/targeted evidence.

### Milestone M01.4 — Evidence-driven escalation

Consume context, impact, diff, failure, and verification receipts to raise rigor/lane monotonically. Invalidate only stale downstream plans and continue from current progress.

**Usable improvement:** deceptively small tasks become safe without making every task expensive upfront.

**Exit gate:** local-to-shared, schema, security, unexpected-diff, and repeated-failure transitions are deterministic; no automatic mid-run de-escalation.

## M02 — Bug Fix & Issue Implementation

**Existing owners:** task router, bug triage, resolver, impact context, execution contracts, current skills and agent policies.

**Outcome:** two high-value workflow policies compose existing capabilities; no generic playbook engine is required.

### Milestone M02.1 — Capability policy compiler

For each route, resolve optional capabilities into `required`, `recommended`, and `suppressed`, each with an evidence reason and budget result. Preserve the current small active-skill set.

**Usable improvement:** a large registry activates only a tiny relevant subset.

**Exit gate:** every expensive candidate—impact, design, TDD, review, subagent, smart tier, broad verification—has a deterministic activation predicate and suppression reason.

### Milestone M02.2 — Root-cause bug workflow

Compose locate/triage, bounded hypothesis, evidence for/against, minimal fix, targeted reproduction, regression verification, and bounded recovery inside `find-cause`. Store rejected hypotheses compactly for the run.

**Usable improvement:** fewer repeated guesses and stronger “fixed” claims.

**Exit gate:** deterministic, intermittent, shared-runtime, and non-reproducible bug fixtures return an explicit root-cause/evidence state and respect attempt limits.

### Milestone M02.3 — Issue implementation workflow

Compose goal/done-condition normalization, analog lookup, conditional design, implementation, targeted verification, impact widening, and completion across `local-build`, `shared-edit`, and `map-impact`.

**Usable improvement:** small feature requests stay lightweight while shared changes gain appropriate rigor.

**Exit gate:** tiny, local, standard, shared, cross-engine, and migration-like issue fixtures choose the expected route and proof level.

## M03 — Verification, Evidence & Conditional Design

**Existing owners:** `verificationPlan.js`, impact catalog/context, execution ledger, completion gate, model/subagent policy.

**Outcome:** proof strength follows actual risk; architecture ceremony activates only for novelty and consequential alternatives.

### Milestone M03.1 — Rigor-aware verification and completion

Feed rigor ceilings and discovered impact into the existing targeted-first planner. Compile completion requirements from execution mode, rigor, task invariants, and artifact class.

**Usable improvement:** trivial tasks avoid broad suites; risky tasks cannot finish from weak evidence.

**Exit gate:** UI/runtime/migration/packaging fixtures require outcome-appropriate evidence; informational and delivery-only tasks never acquire write debt.

### Milestone M03.2 — Precedent, novelty, and architecture signals

Extend context/impact evidence with established analog, new ownership boundary, new state/persistence/interface, cross-engine effect, and competing-solution signals.

**Usable improvement:** UKit can distinguish “follow the existing pattern” from real architecture work.

**Exit gate:** strong precedent lowers design depth; novelty raises it within task-rigor ceiling; signals are source-backed rather than keyword-only.

### Milestone M03.3 — Conditional design and review modes

Represent D0-D4 as depth inside the route, not as a Design Router. Reuse architect/reviewer/model roles. Challenge, adversarial review, or judge activates only on explicit evidence and budget.

**Usable improvement:** serious architecture receives challenge while normal coding avoids Arena-like overhead.

**Exit gate:** R0 cannot activate design; R2 defaults to D0/D1; R3/R4 can reach deeper modes; no Arena activation occurs from vague words alone.

## M04 — Continuity & Safe Learning

**Existing owners:** route summary, continuation state, execution ledger, stop coordinator, handoff, memory and learning candidates.

**Outcome:** long tasks resume accurately and improve through proposals rather than self-modifying stable policy.

### Milestone M04.1 — Compact resumable workflow state

Persist route version, mode, rigor, remaining budget, phase, invariants, bounded hypotheses/decisions, receipts, escalation history, and next action. Resume without rereading the master or repeating completed phases.

**Usable improvement:** `continue` and post-compaction work restart at the correct step.

**Exit gate:** interruption, compaction, and handoff fixtures resume deterministically; source/index changes invalidate affected plans; stale task boundaries reset state.

### Milestone M04.2 — Candidate learning and delta overlays

Convert repeated corrections, suppressions, escalations, and outcomes into scoped candidates. Reuse current manual promotion and hygiene. Store deltas, never copied workflow forks.

**Usable improvement:** UKit proposes better defaults without silently changing behavior.

**Exit gate:** promotion requires evidence; contradictions become conditional rules; user/project/session data cannot leak across scope; rollback removes an overlay cleanly.

## M05 — Evaluation & Cross-Engine Rollout

**Existing owners:** Vitest suites, consistency tests, diagnostics, route telemetry, adapter fixtures.

**Outcome:** capability growth is accepted only when quality improves without unacceptable ceremony, latency, or cost.

### Milestone M05.1 — Behavioral benchmark corpus

Build representative tasks for R0-R4, bug types, issue scopes, hidden-impact escalation, artifact verification, continuation, and negative requirements. Record the current UKit baseline before changing defaults.

**Usable improvement:** regressions become visible and reproducible.

**Exit gate:** corpus runs deterministically enough for comparative gates and includes Vietnamese/English prompt variants.

### Milestone M05.2 — Shadow, canary, and adapter promotion

Measure route accuracy, completion quality, human correction, context/tool/subagent/smart usage, and elapsed time. Verify equivalent stable-role behavior across Claude, Codex, and OMP. Promote features progressively with one-boundary rollback.

**Usable improvement:** safer rollout with measurable proof that Fast Path remains fast.

**Exit gate:** R0/R1 ceremony does not regress versus baseline; seeded hidden risk escalates; R2-R4 quality gates pass; adapter contracts remain provider-neutral.

## M06 — Advanced Capability Experiments

**Existing owners:** current orchestrator, subagent policy, model tiers, design/review modes, continuation and evaluation.

**Outcome:** rare high-complexity work can gain deeper reasoning without imposing default runtime cost.

### Milestone M06.1 — Arena, Swarm, and smart-judge experiments

Arena is a conditional multi-candidate design mode; Swarm is parallel independent fact gathering; smart judge synthesizes evidence. Parallel mutation of one worktree remains forbidden.

**Usable improvement:** optional deeper analysis for truly contested or broad work.

**Exit gate:** each experiment demonstrates net quality gain over the best single-agent route after latency/cost; otherwise it remains disabled or is removed.

### Milestone M06.2 — Dynamic workflow and program orchestration experiment

Only after stable route, workflow, evidence, continuation, and evaluation contracts exist, test bounded dynamic workflow composition and multi-task orchestration in isolation.

**Usable improvement:** potential support for long autonomous programs without burdening daily work.

**Exit gate:** finite no-progress breaker, isolation, rollback, and completion evidence hold under fault injection; no automatic promotion to default.

## M07 — Project-wide UNIC Decision Agent

**Entry gate:** M01-M05 behavior is installed, evaluated, rollback-proven, and conformant across supported engines. M06 does not block M07.

**Existing owners:** task router, execution contracts, model/subagent policy, route catalog, verification planner, workflow/continuation/learning owners, ledger, UNIC provider handling, and cross-engine adapters.

**Outcome:** one Decision Agent backed by logical model `unic-decision` is the mandatory AI policy gateway before lane start and at every later registered consequential decision boundary. It does not replace deterministic owner authority.

### Milestone M07.1 — Decision Agent protocol, preflight, and cache contracts

Implement the thin typed protocol specification, host model/effort capability maps, atomic preflight, decision leases, cache epochs, apply acknowledgements, redaction, circuit breaking, deterministic fallback, and offline fixtures behind `off`.

**Usable improvement:** one safe interface exists for lane/model/reasoning/rigor/capability decisions without changing runtime behavior.

**Exit gate:** choice/noul/score batches, multilingual routing, low/medium/high/max mapping, invalid output, lease invalidation, cache-safe and new-epoch paths, zero tool execution/feed-back, and secret handling pass offline.

### Milestone M07.2 — Complete decision catalog and shadow preflight

Inventory every consequential nondeterministic choice in M01-M05. Register its stable key, owner, candidates, hard constraints, probability/fallback policy, cache sensitivity, and lease. Run an atomic shadow preflight before each eligible lane and later shadow batches at registered boundaries while baseline policy remains authoritative.

**Usable improvement:** maintainers can compare proposed lane/model/effort and all other policy choices before enforcement.

**Exit gate:** no uncovered consequential AI decision; preflight precedes lane start; shadow adds at most one R0/R1 batch; leases suppress redundant calls; telemetry is bounded and redacted; failure leaves baseline unchanged.

### Milestone M07.3 — Bounded Decision Agent enforcement

Canary atomic preflight on low-risk task classes, then progressively enforce workflow/verification and design/review/continuation/learning families. Existing owners validate raw probability, host capability, cache compatibility, hard floors, and completion requirements before committing answers.

**Usable improvement:** the Decision Agent consistently chooses lane, model, reasoning effort, and later policy while generation models focus on execution.

**Exit gate:** canaried families meet baseline quality/latency/cost; every applied setting has a host acknowledgement; unsafe cache changes start a fresh epoch; outage and abstention follow deterministic policy; no safety/completion bypass exists.

### Milestone M07.4 — Default project coverage and cross-engine conformance

Promote registered families to default after evidence. Enforce CI coverage for new AI decisions, prove Claude/Codex/OMP logical conformance, and require later M06 experiments to consume the same catalog.

**Usable improvement:** the entire project has one auditable AI decision plane with dynamic reasoning effort and cache-aware execution.

**Exit gate:** every enabled lane starts from accepted/fallback preflight; no active legacy AI judge exists outside the catalog; cross-engine adapters agree on normalized decisions/fallback; global and family rollback pass outage simulations.

Detailed normative behavior is in [`UNIC_DECISION_SPEC.md`](UNIC_DECISION_SPEC.md) and [`roadmaps/M07-unic-decision-plane.md`](roadmaps/M07-unic-decision-plane.md).

## Companion Implementation Specifications

- [`CONTRACTS.md`](CONTRACTS.md) defines the additive data/state contracts shared by the streams.
- [`UNIC_DECISION_SPEC.md`](UNIC_DECISION_SPEC.md) defines the Decision Agent protocol, mandatory preflight, effort/lease, cache, application, fallback, and conformance rules.
- [`DEPENDENCY_GRAPH.md`](DEPENDENCY_GRAPH.md) defines the milestone DAG and safe parallel lanes.
- [`IMPLEMENTATION_MAP.md`](IMPLEMENTATION_MAP.md) maps each milestone to likely current source, shipped mirror, and test owners.
- [`TEST_MATRIX.md`](TEST_MATRIX.md) defines positive, negative, artifact, continuation, fault, and adapter coverage.
- [`MIGRATION_ROLLBACK.md`](MIGRATION_ROLLBACK.md) defines off/shadow/canary/default rollout and rollback boundaries.
- [`TASK_BREAKDOWN.md`](TASK_BREAKDOWN.md) decomposes all twenty milestones into implementation-sized tasks.

## Dependency and Parallelism

| Stream | Depends on | Safe parallel work |
|---|---|---|
| M01 | Current green baseline | Benchmark fixture authoring |
| M02 | M01.1-M01.4 | Bug and issue fixtures may proceed separately |
| M03 | M01, M02 contracts | Artifact-fixture authoring |
| M04 | Stable M02/M03 state vocabulary | M05 metric definitions |
| M05 | Evidence from all earlier milestones | Runs continuously from M01 |
| M06 | M03-M05 exit gates | Isolated experiments only |
| M07 | M01-M05 installed/evaluated/rollback-proven | Protocol fixtures and endpoint revalidation may prepare earlier; enforcement waits |

Shared canonical files and installed mirrors are changed serially. Read-only research and independent fixture design may run in parallel.

## Standard Specification and Release Gate

Each stream specification defines current owner, scope/non-goals, entry gate, functional and non-functional contracts, source/mirror/test surfaces, ordered slices, acceptance, rollback, and deferred work. Implementation must begin with current-source and upstream revalidation.

If an implementation cycle changes the package version, the repository policy requires `npm publish --dry-run`, real `npm publish`, and verification that npm equals `package.json` before completion. That repository-only policy must never be copied into shipped templates.

## Program Completion

The merged UKit is complete when tiny work remains tiny, normal bug and issue work completes with stronger targeted proof, hidden risk escalates before unsafe completion, architecture and multi-agent modes stay evidence-gated, interrupted work resumes correctly, learning remains candidate-based, and the same capability-role contracts hold across supported engines. The post-core program is complete when every enabled lane also begins with a validated Decision Agent preflight, every later consequential AI choice is cataloged, execution model and reasoning effort are host-valid and cache-aware, and deterministic safety/completion behavior survives decision-service outage.
