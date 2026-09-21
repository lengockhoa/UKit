# Program Roadmap

## Delivery Strategy

The program is dependency-driven, not calendar-driven. Each roadmap must ship a useful improvement and preserve current behavior before the next layer begins. No stage requires the full architecture to exist before users receive value.

```text
Foundation: R01 -> R02 -> R03
Daily workflows: R04 -> R05 + R06 -> R07
Advanced rigor: R08 -> R09 -> R10
Promotion gate: R11
Experiments: R12
```

R05 and R06 may proceed in parallel after R04 if they touch isolated workflow-policy files; changes to canonical contracts and installed mirrors remain serialized.

## Wave A — One Control Plane

### R01 — Resolved Task Contract

Unify route output around a versioned contract while retaining all existing execution modes, completion behavior, model tiers, and adapter parity. This creates one extension point for rigor and workflow policy. User-visible improvement: clearer and more stable routing diagnostics without changing normal work.

Entry: current execution-contract sync tests are green. Exit: source and installed route helpers emit semantically equivalent route contracts, informational tasks have no mutation debt, and old consumers remain compatible.

### R02 — Adaptive Rigor & Fast Path

Add R0-R4 classification, ceremony ceilings, suppression decisions, and a formal fast path before optional skill/playbook activation. User-visible improvement: tiny edits perform only locate, edit, targeted verification, and completion unless evidence forces escalation.

Entry: R01 route schema exists. Exit: golden fixtures prove low-risk tasks suppress heavyweight capabilities and high-risk signals cannot remain R0/R1.

### R03 — Evidence-Driven Escalation

Allow context, impact, edit, and verification receipts to raise route rigor or lane without restarting the task. User-visible improvement: a deceptively small change becomes safer as soon as shared impact is discovered.

Entry: R02 budgets and reason codes exist. Exit: deterministic transition tests cover local-to-shared, targeted-test failure, schema/security, and repeat-failure escalation; no automatic mid-run de-escalation occurs.

## Wave B — High-Value Workflows

### R04 — Capability Activation and Suppression

Compile route evidence and budgets into a tiny active set of required, recommended, and suppressed capabilities. User-visible improvement: UKit has a large skill library without activating irrelevant skills, agents, reviews, or design phases.

Entry: R02 route contains rigor and budget. Exit: every optional expensive capability has an evidence predicate, suppression reason, and budget check; active skill compatibility remains bounded.

### R05 — Bug-Fix Workflow

Compose index triage, hypotheses, root-cause evidence, minimal fix, targeted verification, and bounded recovery into the existing `find-cause` lane. User-visible improvement: faster root-cause fixes with fewer repeated dead ends.

Entry: R03 escalation and R04 capability policy exist. Exit: representative deterministic, intermittent, shared-runtime, and non-reproducible bug fixtures finish with root-cause/evidence status and respect attempt limits.

### R06 — Issue Implementation Workflow

Compose issue normalization, analog discovery, conditional design, implementation, targeted verification, impact widening, and completion into existing implementation lanes. User-visible improvement: small feature requests stay light while broad changes receive design and impact work only when necessary.

Entry: R03 and R04. Exit: tiny, local, standard, shared, and migration-like issue fixtures choose appropriate rigor and complete with no duplicate workflow engine.

### R07 — Verification and Completion Proof

Integrate rigor depth with the existing verification planner and completion ledger, including artifact-aware evidence. User-visible improvement: neither over-testing trivial work nor declaring risky UI/runtime/migration work done from build output alone.

Entry: R05/R06 workflow contracts. Exit: completion predicates are generated from mode, rigor, task invariants, and discovered impact; targeted-first behavior remains default; real-artifact fixtures are enforced where required.

## Wave C — Conditional Intelligence and Continuity

### R08 — Impact and Architecture Rigor

Add novelty/precedent signals, design depth D0-D4 under task rigor, and conditional challenge/review. User-visible improvement: architecture effort is reserved for actual design choices and wide effects.

Entry: R07 evidence vocabulary. Exit: established-pattern tasks suppress design; new boundaries and competing designs elevate it; Arena remains off unless multiple consequential alternatives exist.

### R09 — Resumable Workflow and Decision State

Persist compact route, budget, phase, invariants, hypotheses/decisions, receipts, and next action through compaction or handoff. User-visible improvement: “continue” resumes correctly without rereading the whole repository or research corpus.

Entry: stable workflows and evidence from R05-R08. Exit: interruption/compaction fixtures resume from the next valid phase, invalidate stale plans on source change, and do not duplicate completed steps.

### R10 — Candidate Learning and Overlays

Feed observed suppressions, escalations, corrections, and workflow outcomes into the existing candidate-learning system. User-visible improvement: UKit can propose scoped refinements without silently changing stable behavior.

Entry: R09 durable run records and R11-compatible metrics schema. Exit: candidate promotion remains explicit, contradictions are detected, overlays are deltas rather than forks, and project/user leakage tests pass.

## Wave D — Measure Before Expanding

### R11 — Evaluation, Compatibility, and Rollout

Create representative behavioral suites and shadow/canary rollout gates for route quality, completion quality, latency, context/tool cost, human correction, and cross-engine conformance. User-visible improvement: new intelligence cannot quietly make ordinary work slower or less reliable.

Entry: each prior roadmap contributes fixtures and telemetry. Exit: promotion thresholds are defined and met against the pre-program baseline; rollback is one config/version boundary; Claude, Codex, and OMP behavior contracts pass.

Although numbered later, R11's measurement primitives begin in R01 and evolve continuously. The final R11 phase validates the integrated system.

### R12 — Advanced Autonomy Experiments

Experiment with Arena, Swarm, smart judge, dynamic workflow synthesis, and program orchestration behind R4/evaluation gates. User-visible improvement is optional deeper reasoning for rare hard work, with zero cost to default routes.

Entry: R11 baseline and rollback gates pass. Exit: each experiment demonstrates a statistically or operationally meaningful quality gain that exceeds added latency/cost and does not weaken safety; otherwise it stays disabled or is removed.

## Dependency Matrix

| Roadmap | Depends on | Can run beside | Blocks |
|---|---|---|---|
| R01 | Current green baseline | Documentation/index work | R02 |
| R02 | R01 | Fast-path benchmark authoring | R03, R04 |
| R03 | R02 | Telemetry fixture design | R05, R06 |
| R04 | R02 | R03 late tests | R05, R06 |
| R05 | R03, R04 | R06 | R07, R09 |
| R06 | R03, R04 | R05 | R07, R09 |
| R07 | R05, R06 | Evaluation fixture collection | R08, R09 |
| R08 | R07 | R09 schema design | R12 |
| R09 | R05-R08 stable contracts | R08 late tests | R10 |
| R10 | R09, metrics schema | R11 analysis | Advanced promotion |
| R11 | Metrics from all stages | Continuous throughout | R12 promotion |
| R12 | R08, R09, R11 | Isolated experiments only | None |

## Program-Wide Specification Template

Every roadmap specification contains: objective and user value; current baseline and ownership; scope and non-goals; dependencies and entry gate; functional and non-functional requirements; data contracts and reason codes; affected source/mirror/test surfaces; ordered implementation slices; targeted, consistency, integration, and behavioral verification; acceptance and exit criteria; compatibility and migration; observability; rollback; risks; and explicit deferred work.

## Release and Rollout Policy

Implementation should use additive route fields, shadow classification, and configuration gates before changing defaults. Each roadmap should land in the smallest publishable increment. If implementation changes the package version, the repository release policy requires `npm publish --dry-run`, real `npm publish`, and verification that the npm version equals `package.json` in the same cycle.

No pstack roadmap may copy that repository-only release policy into shipped project templates.

## Program Completion Gate

The integrated program is complete only when representative R0/R1 tasks are no slower in ceremony than the baseline, R2 workflows improve completion quality without unacceptable latency, R3/R4 tasks demonstrate stronger impact and outcome evidence, dynamic escalation catches seeded hidden risk, task routes remain provider-neutral across all adapters, learning cannot mutate stable policy without promotion, and advanced experiments remain opt-in unless measured gains justify default activation.
