# pstack Capability Adoption Matrix

## Decision Method

Each concept is judged on user value, frequency, risk reduction, fit with existing UKit, implementation and maintenance cost, latency/token cost, dependency burden, and duplication risk. Decisions use five states:

- **Merge** — behavior already has a natural owner in UKit; extend that owner.
- **Adapt** — preserve the outcome but normalize the pstack-specific interface or scope.
- **Experiment** — isolate behind configuration and evaluation before promotion.
- **Defer** — useful, but blocked by lower-level contracts or insufficient demand.
- **Reject** — conflicts with UKit principles or duplicates a working subsystem.

“Merge” never means copying upstream code blindly. Every implementation phase must revalidate current upstream and current UKit source.

## Foundation and Daily Engineering

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| Poteto/task-mode selection | Existing route scoring and seven execution modes | Merge | `taskRouting.js` + execution contracts | Add rigor/budget/evidence; do not create another router | R01 |
| Rigor detection / risk-adaptive rigor | Partial via task type, risk profile, mode | Merge now | Execution contracts + resolved route | Central user requirement; must precede capability activation | R02 |
| Fast path | Partial in `tiny-fix` and `local-fix` | Merge now | Existing low-cost lanes | Formalize suppression, targeted sanity, escalation | R02 |
| Goal + checkable outcome | Partial intent and completion state | Adapt | Resolved route completion predicate | Infer bounded done conditions; do not force user ceremony | R01/R07 |
| Read-only vs mutating route | Existing informational route | Merge | Task router | Preserve no fabricated write debt | R01 |
| Sticky execution mode / new-task boundary | Compact route and continuation exist | Adapt | Route state / continuation | Persist only compact state; invalidate on material context change | R09 |
| Bug-fix playbook | Debug route, triage, root-cause policies exist | Merge now | `find-cause` workflow | Highest-value workflow; hypothesis and bounded recovery are additions | R05 |
| Feature/issue playbook | `local-build`, shared and impact lanes exist | Merge now | Implementation workflow | Compose existing lanes rather than add public commands | R06 |
| Refactor/migration playbooks | Risk and impact primitives exist | Adapt later | Implementation + design policies | Add as presets after bug/issue workflows validate composition | R08 |
| 23 named playbooks | No need for public one-to-one surface | Reject as commands; adapt behavior | Internal workflow registry | Large command surface adds confusion and overlap | R04-R08 |
| PBIR/full workflow runtime | No first-class general IR | Defer | Control plane compiler | Start with typed route + two workflows; promote only if duplication metrics justify | R09+ |
| Dynamic playbook synthesis | No stable eval baseline | Experiment later | Workflow compiler | High contamination and predictability risk | R12 |

## Context, Understanding, and Design

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| `/how`, `/why`, `/recall`, `/teach` | Index, context resolver, memory retrieval | Merge behavior | Context and explanation lanes | One Code Understanding capability; no four cloned commands | R04 |
| Understand-code phase | Index-first and resolver already mandatory | Merge | Context plan | Rigor bounds depth and reads | R02/R04 |
| Principle registry | Durable rules spread across instructions/skills/contracts | Adapt narrowly | Policy metadata on route/workflows | Start with machine-checkable predicates; avoid prose library injection | R04 |
| Design signals | Some prompt/risk signals exist | Adapt | Route evidence | Add novelty, boundary, state, interface, persistence signals | R08 |
| D0-D4 design rigor | Not explicit | Adapt | Nested design policy | Task rigor sets ceiling; no independent Design Router | R08 |
| Architect | Available as specialist skill | Merge conditionally | Design & Deliberation capability | Activate only for novelty/architecture evidence | R08 |
| Arena | No dedicated runtime | Experiment | Design & Deliberation mode | Only when materially different viable designs exist | R12 |
| Interrogate | Review capabilities exist | Split and adapt | Assumption challenge + adversarial review | Avoid ambiguous command semantics | R08/R12 |
| Swarm | Selective subagent policy exists | Experiment | Orchestration policy | Read-only independent lanes first; no default fan-out | R12 |
| Existing-pattern detector | Analog context support exists | Merge | Context resolver / route evidence | Strong precedent should lower design depth | R08 |
| Blast-radius analysis | Impact catalog/context exist | Merge | Existing impact subsystem | Activate from shared/public/schema signals, not every change | R03/R08 |

## Verification, Evidence, and Quality

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| Create/maintain verification | Verification planner and related-test mapping exist | Merge | `verificationPlan.js` | Add rigor depth, artifact classes, maintenance feedback | R07 |
| Show-me-your-work | Completion receipts/ledger exist | Merge | Existing evidence ledger | Structured compact evidence, not verbose narration | R07 |
| Decision ledger | Handoff/memory/ledger pieces exist | Adapt | Execution ledger | Persist consequential alternatives and reasons only | R09 |
| Hypothesis ledger | No explicit debugging structure | Adapt | Bug workflow state | Bounded hypotheses; rejected paths prevent loops | R05 |
| TDD | Testing skill and route exist | Adapt conditionally | Capability policy + issue workflow | Trigger from behavior/regression evidence; never default for trivial work | R04/R06 |
| Cleanup/no-comments/unslop lenses | Review and docs skills exist | Merge behavior | Quality review | Lenses, not mandatory stages or public skills | R04/R07 |
| Smart judge | Smart tier and diff review exist | Adapt | Review policy | Evidence-triggered and budgeted | R08/R12 |
| Green build = done | Known anti-pattern | Reject | Completion predicate | Require outcome-appropriate evidence | R07 |
| Every review comment accepted | Known anti-pattern | Reject | Review synthesis | Findings need evidence and applicability checks | R07 |
| Full verification on every task | Conflicts with targeted-first policy | Reject | Verification planner | Violates ceremony budget and latency goals | R02/R07 |

## Models, Agents, Continuity, and Autonomy

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| Four-core model setup | Lite/code/smart plus vision already canonical | Merge only metadata | Existing model tier config | Never branch on provider identity | R01/R02 |
| Specialist profiles | Existing named agents and role routing | Adapt | Capability metadata | Roles are capability profiles, not hard-coded models | R04 |
| Model advisor / cross-engine judge | Advisor config exists | Experiment | Model policy | Evaluate quality gain versus latency/cost | R11/R12 |
| Session pickup/pause/handoff | Existing continuity and handoff | Merge | Current state/continuation | Add route, budget, unresolved evidence; no new store | R09 |
| Autonomous bounded loop | Existing unattended completion and finite recovery | Merge | Current stop coordinator/ledger | Add rigor budget and progress receipts | R03/R09 |
| Overnight/autopilot loops | High risk and weak evaluation | Defer | Program orchestration | Requires R07, R09, R11 gates | R12 |
| Program orchestration / multi-PR | Not daily core | Defer | Future program layer | Do not burden task runtime before measured need | R12 |
| Multiple writers in one worktree | Explicit anti-pattern | Reject | Orchestration invariant | Parallel reads, serialized mutations, isolated worktrees when justified | R12 |
| Shipping/open-PR/babysit | UKit is distribution-oriented but task is broader | Defer | Shipping policy | Connector/tool dependent; not needed for core pstack-class coding | Post-R12 |
| Worktree cleanup | Repo maintenance exists | Adapt later | Workspace manager | Only with ownership and dirty/merge/session checks | Post-R12 |

## Scope, Learning, Evaluation, and Automation

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| User/project/machine/session hierarchy | Project/session runtime exists; full user scope not proven | Defer broad layout | Runtime config resolver | Avoid speculative storage tree; add scope only from concrete need | R10 |
| Playbook forks | Master recommends overlays | Reject | Overlay resolver | Deltas are safer than copied workflows | R10 |
| Reflect/automate-me | Candidate learning exists | Merge | Existing learning subsystem | Candidate-only, repeated evidence, conflict detection | R10 |
| Automatic stable-workflow mutation | Manual promotion is current policy | Reject | Learning promotion gate | Prevent policy contamination and silent regressions | R10 |
| Learning decay | Not essential initially | Experiment | Learning hygiene | Add only when stale candidates measurably accumulate | R10/R11 |
| Contradiction detection | Memory hygiene exists | Merge | Existing hygiene | Preserve conditional preferences rather than flattening | R10 |
| Skill/playbook evaluation | Partial tests, no dedicated benchmark suite | Merge incrementally | Test/eval fixtures | Behavioral fixtures first; full framework later | R11 |
| Cross-engine evaluation | Adapter parity matters | Adapt | Behavior conformance suite | Compare stable roles and behavior, not providers | R11 |
| Workflow optimizer | No need before stable workflow IR | Defer | Future compiler | Premature without execution traces and composition | R12+ |
| Event automation/Benny | External dependency and weak core fit | Defer | Optional automation | Keep outside core until concrete event use case | Post-R12 |
| Runtime/trace forensics | Some diagnostics exist | Adapt on demand | Diagnostics | Useful for real liveness/performance incidents, not every task | R05/R11 |
| Full benchmark laboratory | Expensive and broad | Defer | Evaluation framework | Start with golden route/evidence fixtures and representative tasks | R11 |

## Consolidated Target Subsystems

The master lists up to 23 conceptual systems. UKit should implement at most eight coherent ownership areas, most of which already exist:

| Ownership area | Absorbed concepts |
|---|---|
| Unified Task Control Plane | scope, intent, route, rigor, budgets, model/capability selection |
| Workflow Policies | bug fix, issue implementation, refactor/migration presets, optional composition |
| Context & Impact | how/why/recall, analogs, blast radius, invariants |
| Design & Deliberation | architect, challenge, arena, adversarial review, judge |
| Verification & Evidence | test planning, real artifacts, completion, decision/hypothesis receipts |
| Continuity & Autonomy | continuation, handoff, bounded recovery, stop policy |
| Learning & Overlays | reflection, candidates, conflict detection, scoped promotion |
| Evaluation & Diagnostics | route fixtures, quality/cost metrics, cross-engine conformance, forensics |

No ownership area is permission to create a package immediately. Package boundaries follow demonstrated cohesion in source.

## Feasibility Summary

Highly compatible and feasible now: adaptive rigor, fast path, ceremony budgets, activation/suppression evidence, dynamic escalation, bug and issue workflows, proportional verification, compact evidence, and conditional design depth. Feasible after foundations: resumable workflow state, overlays, contradiction-aware learning, representative evaluation, and conditional multi-agent deliberation. Valuable but deferred: generalized PBIR optimization, overnight program orchestration, shipping automation, user-global storage, event automation, and full benchmark infrastructure. Rejected: pstack command cloning, always-on agents/design/TDD/review, parallel routers, provider-specific behavior, automatic policy self-mutation, and completion from build success alone.
