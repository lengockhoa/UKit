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
| Poteto/task-mode selection | Existing route scoring and seven execution modes | Merge | `taskRouting.js` + execution contracts | Add rigor/budget/evidence; do not create another router | M01.1 |
| Rigor detection / risk-adaptive rigor | Partial via task type, risk profile, mode | Merge now | Execution contracts + resolved route | Central user requirement; must precede capability activation | M01.2 |
| Fast path | Partial in `tiny-fix` and `local-fix` | Merge now | Existing low-cost lanes | Formalize suppression, targeted sanity, escalation | M01.3 |
| Goal + checkable outcome | Partial intent and completion state | Adapt | Resolved route completion predicate | Infer bounded done conditions; do not force user ceremony | M01.1/M03.1 |
| Read-only vs mutating route | Existing informational route | Merge | Task router | Preserve no fabricated write debt | M01.1 |
| Sticky execution mode / new-task boundary | Compact route and continuation exist | Adapt | Route state / continuation | Persist only compact state; invalidate on material context change | M04.1 |
| Bug-fix playbook | Debug route, triage, root-cause policies exist | Merge now | `find-cause` workflow | Highest-value workflow; hypothesis and bounded recovery are additions | M02.2 |
| Feature/issue playbook | `local-build`, shared and impact lanes exist | Merge now | Implementation workflow | Compose existing lanes rather than add public commands | M02.3 |
| Refactor/migration playbooks | Risk and impact primitives exist | Adapt later | Implementation + design policies | Propose bounded presets only after M02 workflows and M03 verification/design contracts pass; generalized composition remains M06.2 | Post-M03 gate; no default before M05 |
| 23 named playbooks | No need for public one-to-one surface | Reject as commands; adapt behavior | Internal workflow policy | Large command surface adds confusion and overlap | M02-M03 |
| PBIR/full workflow runtime | No first-class general IR | Defer to experiment gate | Existing control plane | Start with typed route + two workflows; test a general IR only if duplication metrics justify it | M06.2 after M05 |
| Dynamic playbook synthesis | No stable eval baseline | Experiment later | Existing workflow policy | High contamination and predictability risk | M06.2 |

## Context, Understanding, and Design

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| `/how`, `/why`, `/recall`, `/teach` | Index, context resolver, memory retrieval | Merge behavior | Context and explanation lanes | One Code Understanding capability; no four cloned commands | M02.1 |
| Understand-code phase | Index-first and resolver already mandatory | Merge | Context plan | Rigor bounds depth and reads | M01.2/M02.1 |
| Principle registry | Durable rules spread across instructions/skills/contracts | Adapt narrowly | Policy metadata on route/workflows | Start with machine-checkable predicates; avoid prose library injection | M02.1 |
| Design signals | Some prompt/risk signals exist | Adapt | Route evidence | Add novelty, boundary, state, interface, persistence signals | M03.2 |
| D0-D4 design rigor | Not explicit | Adapt | Nested design policy | Task rigor sets ceiling; no independent Design Router | M03.2 |
| Architect | Available as specialist skill | Merge conditionally | Design & Deliberation capability | Activate only for novelty/architecture evidence | M03.2 |
| Arena | No dedicated runtime | Experiment | Design & Deliberation mode | Only when materially different viable designs exist | M06 |
| Interrogate | Review capabilities exist | Split and adapt | Assumption challenge + adversarial review | Avoid ambiguous command semantics | M03.2/M06 |
| Swarm | Selective subagent policy exists | Experiment | Orchestration policy | Read-only independent lanes first; no default fan-out | M06 |
| Existing-pattern detector | Analog context support exists | Merge | Context resolver / route evidence | Strong precedent should lower design depth | M03.2 |
| Blast-radius analysis | Impact catalog/context exist | Merge | Existing impact subsystem | Activate from shared/public/schema signals, not every change | M01.4/M03.2 |

## Verification, Evidence, and Quality

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| Create/maintain verification | Verification planner and related-test mapping exist | Merge | `verificationPlan.js` | Add rigor depth, artifact classes, maintenance feedback | M03.1 |
| Show-me-your-work | Completion receipts/ledger exist | Merge | Existing evidence ledger | Structured compact evidence, not verbose narration | M03.1 |
| Decision ledger | Handoff/memory/ledger pieces exist | Adapt | Execution ledger | Persist consequential alternatives and reasons only | M04.1 |
| Hypothesis ledger | No explicit debugging structure | Adapt | Bug workflow state | Bounded hypotheses; rejected paths prevent loops | M02.2 |
| TDD | Testing skill and route exist | Adapt conditionally | Capability policy + issue workflow | Trigger from behavior/regression evidence; never default for trivial work | M02.1/M02.3 |
| Cleanup/no-comments/unslop lenses | Review and docs skills exist | Merge behavior | Quality review | Lenses, not mandatory stages or public skills | M02.1/M03.1 |
| Smart judge | Smart tier and diff review exist | Split | Review policy | A single evidence-triggered smart review may be adapted in M03.3; multi-candidate judge/consensus stays a disabled M06.1 experiment | M03.3 single-review; M06.1 judge |
| Green build = done | Known anti-pattern | Reject | Completion predicate | Require outcome-appropriate evidence | M03.1 |
| Every review comment accepted | Known anti-pattern | Reject | Review synthesis | Findings need evidence and applicability checks | M03.1 |
| Full verification on every task | Conflicts with targeted-first policy | Reject | Verification planner | Violates ceremony budget and latency goals | M01.2/M03.1 |

## Models, Agents, Continuity, and Autonomy

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| Four-core model setup | Lite/code/smart plus vision already canonical | Merge only metadata | Existing model tier config | Never branch on provider identity | M01.1/M01.2 |
| Specialist profiles | Existing named agents and role routing | Adapt | Capability metadata | Roles are capability profiles, not hard-coded models | M02.1 |
| Model advisor / cross-engine judge | Advisor config exists | Experiment | Model policy | Evaluate quality gain versus latency/cost | M05/M06 |
| Session pickup/pause/handoff | Existing continuity and handoff | Merge | Current state/continuation | Add route, budget, unresolved evidence; no new store | M04.1 |
| Autonomous bounded loop | Existing unattended completion and finite recovery | Merge | Current stop coordinator/ledger | Add rigor budget and progress receipts | M01.4/M04.1 |
| Overnight/autopilot loops | High risk and weak evaluation | Defer | Program orchestration | Requires M03.1, M04.1, M05 gates | M06 |
| Program orchestration / multi-PR | Not daily core | Defer | Future program layer | Do not burden task runtime before measured need | M06 |
| Multiple writers in one worktree | Explicit anti-pattern | Reject | Orchestration invariant | Parallel reads, serialized mutations, isolated worktrees when justified | M06 |
| Shipping/open-PR/babysit | UKit is distribution-oriented but task is broader | Defer | Shipping policy | Connector/tool dependent; not needed for core pstack-class coding | Post-M06 |
| Worktree cleanup | Repo maintenance exists | Adapt later | Workspace manager | Only with ownership and dirty/merge/session checks | Post-M06 |

## Scope, Learning, Evaluation, and Automation

| pstack concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| User/project/machine/session hierarchy | Project/session runtime exists; full user scope not proven | Defer broad layout | Runtime config resolver | Avoid speculative storage tree; add scope only from concrete need | M04.2 |
| Playbook forks | Master recommends overlays | Reject | Overlay resolver | Deltas are safer than copied workflows | M04.2 |
| Reflect/automate-me | Candidate learning exists | Merge | Existing learning subsystem | Candidate-only, repeated evidence, conflict detection | M04.2 |
| Automatic stable-workflow mutation | Manual promotion is current policy | Reject | Learning promotion gate | Prevent policy contamination and silent regressions | M04.2 |
| Learning decay | Not essential initially | Experiment | Learning hygiene | Add only when stale candidates measurably accumulate | M04.2/M05 |
| Contradiction detection | Memory hygiene exists | Merge | Existing hygiene | Preserve conditional preferences rather than flattening | M04.2 |
| Skill/playbook evaluation | Partial tests, no dedicated benchmark suite | Merge incrementally | Test/eval fixtures | Behavioral fixtures first; full framework later | M05 |
| Cross-engine evaluation | Adapter parity matters | Adapt | Behavior conformance suite | Compare stable roles and behavior, not providers | M05 |
| Workflow optimizer | No need before stable workflow IR | Defer | Future compiler | Premature without execution traces and composition | M06+ |
| Event automation/Benny | External dependency and weak core fit | Defer | Optional automation | Keep outside core until concrete event use case | Post-M06 |
| Runtime/trace forensics | Some diagnostics exist | Adapt on demand | Diagnostics | Useful for real liveness/performance incidents, not every task | M02.2/M05 |
| Full benchmark laboratory | Expensive and broad | Defer | Evaluation framework | Start with golden route/evidence fixtures and representative tasks | M05 |

## User-Directed Post-Master Extension — UNIC Decision Agent

This section records a 2026-09-22 user-directed extension. It is not one of the 202 master-derived traceability rows and does not alter their decision totals.

| Extension concept | UKit baseline | Decision | Target owner | Rationale / constraint | Earliest roadmap |
|---|---|---|---|---|---|
| Project-wide Decision Agent | Decisions distributed across canonical owners | Adapt as one AI policy gateway | Thin typed adapter consumed by current owners | All consequential nondeterministic choices pass through `unic-decision`; no second policy authority | M07.1 |
| Mandatory pre-lane preflight | Router/model decisions occur through current policy | Merge after core | Route/execution/model owners | Atomically choose lane, model, effort, rigor, capabilities, verification, lease before cache epoch | M07.1-M07.3 |
| Dynamic reasoning effort | Fixed role/tier policy, host-dependent effort support | Adapt | Existing model policy + host capability map | Portable low/medium/high/max; only host-supported native mappings | M07.1-M07.3 |
| Decision leases | No universal typed-decision lease | Adapt from Astra-Ares pattern | Decision Agent + existing continuation state | Avoid asking on every generation; invalidate on new evidence/input/failure/settings change | M07.1-M07.3 |
| Cache-aware setting changes | Prompt-cache rules exist, no Decision Agent epoch contract | Adapt | Existing prompt-cache policy + host adapters | Decide before lane; mid-lane change only through verified native cache-safe update, otherwise new epoch | M07.1-M07.4 |
| Apply acknowledgement | Existing receipts but no typed setting acknowledgement | Merge | Host adapter + existing ledger | Log applied only after fresh host execution context confirms actual settings | M07.1 |
| Complete decision catalog | No central registry of every consequential AI choice | Merge metadata | Existing owners + M07 catalog | CI coverage without moving route/safety/completion ownership | M07.2-M07.4 |
| Recursive self-decision | No need | Reject | Deterministic bootstrap policy | Agent cannot decide whether/how to call itself; prevents infinite regress | M07.1 |
| Astra-Ares patched-Codex architecture | UKit supports multiple engines | Reject as implementation; adopt patterns | Cross-engine adapters | Keep checkpoint/lease/ack patterns, not native fork/socket/provider architecture | M07.1-M07.4 |

## Consolidated Target Subsystems

The master lists up to 23 conceptual systems. The core remains eight coherent ownership areas, most already present. M07 adds one thin cross-cutting Decision Agent adapter rather than a ninth independent policy subsystem:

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
| Cross-cutting Decision Agent adapter | mandatory typed preflight/checkpoints, effort/lease/cache/application protocol; no independent route/safety/completion state |

No ownership area is permission to create a package immediately. Package boundaries follow demonstrated cohesion in source.

## Feasibility Summary

Highly compatible and feasible now: adaptive rigor, fast path, ceremony budgets, activation/suppression evidence, dynamic escalation, bug and issue workflows, proportional verification, compact evidence, and conditional design depth. Feasible after foundations: resumable workflow state, overlays, contradiction-aware learning, representative evaluation, and conditional multi-agent deliberation. Valuable but deferred: generalized PBIR optimization, overnight program orchestration, shipping automation, user-global storage, event automation, and full benchmark infrastructure. Rejected: pstack command cloning, always-on agents/design/TDD/review, parallel routers, provider-specific behavior, automatic policy self-mutation, and completion from build success alone.
