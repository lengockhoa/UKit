# Master Traceability Matrix

> Source corpus: [`uKit_pstack_Master_v6.md`](uKit_pstack_Master_v6.md)
> Inventory: [`MASTER_INDEX.md`](MASTER_INDEX.md)
> Architecture rule: every master-derived concept resolves into an existing UKit owner, one of M01–M06, or an explicit defer/reject decision. User-directed post-master extensions are recorded separately and do not alter the master totals.

## How to Read This Matrix

The matrix traces every stable named capability in the master: F001–F130, PB-U01–PB-U23, SK-U01–SK-U24, SA-U01–SA-U02, and PR-U01–PR-U23. Repeated prose in Parts I, III, IV, and V is covered by the exhaustive section inventory and collapses into these normalized rows. `Merge` extends an existing owner; `Adapt` preserves the outcome with a smaller UKit-native surface; `Experiment` stays disabled pending M05 evidence. `Defer` makes no current implementation commitment: a row that names M06 is deferred to that explicit experiment gate, while `Post-M06` or `Domain/optional` requires a new concrete-demand proposal.

## Decision Totals

| Decision | Count |
|---|---:|
| Adapt | 97 |
| Defer | 23 |
| Experiment | 15 |
| Merge | 67 |

## F001–F130 Normalized Capability Catalog

| ID | Concept and source | Decision | Stream | Existing-owner resolution | Verification / gate |
|---|---|---|---|---|---|
| `F001` | Unified Task Entry Point (`master:3350`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F002` | Sticky Execution Mode (`master:3382`) | Adapt | M04.1 | Route state / continuation | Persist only compact state; invalidate on material context change |
| `F003` | Explicit New-Task Boundary (`master:3405`) | Adapt | M04.1 | Route state / continuation | Persist only compact state; invalidate on material context change |
| `F004` | Rigor Detection (`master:3422`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F005` | Read-Only vs Mutating Route (`master:3440`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F006` | Goal + Checkable Outcome Prompting (`master:3458`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F007` | Static Playbook (`master:3478`) | Adapt | M02/M05 | Workflow policy over existing owners | Workflow/eval fixtures |
| `F008` | Composed Playbook (`master:3479`) | Defer | M06.2 | No general IR/runtime until 3+ workflows prove duplication | Experiment gate |
| `F009` | Dynamic Playbook (`master:3480`) | Defer | M06.2 | No general IR/runtime until 3+ workflows prove duplication | Experiment gate |
| `F010` | Playbook Resolver (`master:3481`) | Adapt | M02/M05 | Workflow policy over existing owners | Workflow/eval fixtures |
| `F011` | PBIR (`master:3482`) | Defer | M06.2 | No general IR/runtime until 3+ workflows prove duplication | Experiment gate |
| `F012` | Playbook Runtime (`master:3483`) | Defer | M06.2 | No general IR/runtime until 3+ workflows prove duplication | Experiment gate |
| `F013` | Playbook Versioning (`master:3484`) | Adapt | M02/M05 | Workflow policy over existing owners | Workflow/eval fixtures |
| `F014` | Playbook Maturity (`master:3485`) | Adapt | M02/M05 | Workflow policy over existing owners | Workflow/eval fixtures |
| `F015` | Playbook Linter (`master:3486`) | Adapt | M02/M05 | Workflow policy over existing owners | Workflow/eval fixtures |
| `F016` | Playbook Eval (`master:3487`) | Adapt | M02/M05 | Workflow policy over existing owners | Workflow/eval fixtures |
| `F017` | Playbook Explainability (`master:3488`) | Adapt | M02/M05 | Workflow policy over existing owners | Workflow/eval fixtures |
| `F018` | Playbook Overlay (`master:3489`) | Merge | M04 | Continuation/overlay candidate policy | Resume/overlay tests |
| `F019` | Playbook Promotion (`master:3490`) | Defer | M06.2 | No general IR/runtime until 3+ workflows prove duplication | Experiment gate |
| `F020` | Playbook Resume (`master:3491`) | Merge | M04 | Continuation/overlay candidate policy | Resume/overlay tests |
| `F021` | Principle Registry (`master:3505`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F022` | Principle Activation by Context (`master:3521`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F023` | Smallest Correct Change (`master:3536`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F024` | Foundational Thinking (`master:3550`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F025` | Redesign from First Principles (`master:3566`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F026` | Attack the Premise (`master:3578`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F027` | Subtract Before Add (`master:3589`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F028` | Minimize Reader Load (`master:3600`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F029` | Outcome-Oriented Execution (`master:3615`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F030` | Experience First (`master:3627`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F031` | Exhaust Design Space (`master:3637`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F032` | Build the Lever (`master:3649`) | Adapt | M02/M03 | Capability predicates/review lenses | Activation and negative tests |
| `F033` | Subsystem Walkthrough (`master:3669`) | Merge | M02/M04 | Context resolver and compact continuation | Context/resume fixtures |
| `F034` | "Why" Investigation (`master:3686`) | Merge | M02/M04 | Context resolver and compact continuation | Context/resume fixtures |
| `F035` | Change Rationale Reconstruction (`master:3712`) | Merge | M02/M04 | Context resolver and compact continuation | Context/resume fixtures |
| `F036` | Context Recall (`master:3727`) | Merge | M02/M04 | Context resolver and compact continuation | Context/resume fixtures |
| `F037` | Teach Mode / Explain by Layers (`master:3742`) | Merge | M02/M04 | Context resolver and compact continuation | Context/resume fixtures |
| `F038` | Architect Before Commit (`master:3762`) | Adapt | M03 | Conditional design and impact | Precedent/design-depth tests |
| `F039` | Parallel Design Exploration (`master:3777`) | Adapt | M03 | Conditional design and impact | Precedent/design-depth tests |
| `F040` | Arena / Competing Solutions (`master:3791`) | Adapt | M03 | Conditional design and impact | Precedent/design-depth tests |
| `F041` | Interrogate Assumptions (`master:3804`) | Adapt | M03 | Conditional design and impact | Precedent/design-depth tests |
| `F042` | Prototype Before Architecture Lock-In (`master:3818`) | Adapt | M03 | Conditional design and impact | Precedent/design-depth tests |
| `F043` | Blast Radius Analysis (`master:3831`) | Adapt | M03 | Conditional design and impact | Precedent/design-depth tests |
| `F044` | Model the Domain (`master:3845`) | Adapt | M03 | Conditional design and impact | Precedent/design-depth tests |
| `F045` | Fearless Parallelism (`master:3864`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F046` | Independent Workstream Detection (`master:3878`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F047` | Shared Mutable State Detection (`master:3892`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F048` | Smallest Safe Decomposition (`master:3903`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F049` | Agent Role Contracts (`master:3916`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F050` | Reviewer / Judge Separation (`master:3931`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F051` | Cross-Model Deliberation (`master:3945`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F052` | Cross-Engine Deliberation (`master:3959`) | Experiment | M06.1 | Existing subagent/orchestration policy | Comparative and write-isolation tests |
| `F053` | Definition of Done as Predicate (`master:3977`) | Merge | M03 | Verification planner and ledger | Evidence/artifact/completion matrix |
| `F054` | Real Artifact Verification (`master:3998`) | Merge | M03 | Verification planner and ledger | Evidence/artifact/completion matrix |
| `F055` | Evidence Ledger (`master:4022`) | Merge | M03 | Verification planner and ledger | Evidence/artifact/completion matrix |
| `F056` | Before/After Verification (`master:4035`) | Merge | M03 | Verification planner and ledger | Evidence/artifact/completion matrix |
| `F057` | Verification Skill Maintenance (`master:4046`) | Merge | M03 | Verification planner and ledger | Evidence/artifact/completion matrix |
| `F058` | Confidence Classification (`master:4060`) | Merge | M03 | Verification planner and ledger | Evidence/artifact/completion matrix |
| `F059` | Skipped-Step Visibility (`master:4073`) | Merge | M03 | Verification planner and ledger | Evidence/artifact/completion matrix |
| `F060` | Unslop Pass (`master:4090`) | Merge | M02/M03 | Review lenses and output contract | Diff-review fixtures |
| `F061` | No-Comments Review (`master:4103`) | Merge | M02/M03 | Review lenses and output contract | Diff-review fixtures |
| `F062` | Minimal Diff Review (`master:4116`) | Merge | M02/M03 | Review lenses and output contract | Diff-review fixtures |
| `F063` | Code Health Review (`master:4128`) | Merge | M02/M03 | Review lenses and output contract | Diff-review fixtures |
| `F064` | Consumer + Maintainer Output (`master:4145`) | Merge | M02/M03 | Review lenses and output contract | Diff-review fixtures |
| `F065` | Session Pickup (`master:4160`) | Merge | M04 | Continuation/handoff/compact state | Resume and freshness tests |
| `F066` | Pause Safely (`master:4173`) | Merge | M04 | Continuation/handoff/compact state | Resume and freshness tests |
| `F067` | Handoff Brief (`master:4187`) | Merge | M04 | Continuation/handoff/compact state | Resume and freshness tests |
| `F068` | Context Compression (`master:4193`) | Merge | M04 | Continuation/handoff/compact state | Resume and freshness tests |
| `F069` | Autonomous Run Contract (`master:4212`) | Adapt | M04/M06.2 | Existing unattended loop; program forms deferred | Finite-progress/fault tests |
| `F070` | Heartbeat / Re-check Loop (`master:4226`) | Adapt | M04/M06.2 | Existing unattended loop; program forms deferred | Finite-progress/fault tests |
| `F071` | Progress-Gated Iteration (`master:4241`) | Adapt | M04/M06.2 | Existing unattended loop; program forms deferred | Finite-progress/fault tests |
| `F072` | Escape Hatch (`master:4253`) | Adapt | M04/M06.2 | Existing unattended loop; program forms deferred | Finite-progress/fault tests |
| `F073` | Overnight Decision Log (`master:4267`) | Adapt | M04/M06.2 | Existing unattended loop; program forms deferred | Finite-progress/fault tests |
| `F074` | Role-Based Model Selection (`master:4286`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F075` | Reasoning Budget Profiles (`master:4302`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F076` | Inherit-Parent Fallback (`master:4316`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F077` | Multi-Model Review Panel (`master:4326`) | Merge | M01/M05 | Existing stable role mapping and capability policy | Cross-engine role conformance — merge covers role metadata/policy only; multi-candidate judge/consensus stays a disabled M06.1 experiment (see `F126`, ADOPTION_MATRIX Smart judge) |
| `F078` | Capability-Based Routing (`master:4338`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F079` | Transcript Mining (`master:4359`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F080` | Personal Mode Generation (`master:4373`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F081` | Incremental Personal Learning (`master:4385`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F082` | Explicit Pattern Confirmation (`master:4397`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F083` | User Overlay (`master:4409`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F084` | Project Overlay (`master:4419`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F085` | Experience Analyzer (`master:4425`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F086` | Scope Classifier (`master:4438`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F087` | Candidate → Stable Promotion (`master:4452`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F088` | Reflect-on-Task (`master:4458`) | Adapt | M04 | Existing memory candidates and scoped deltas | Scope/conflict/promotion tests |
| `F089` | PR Readiness Gate (`master:4475`) | Defer | Post-M06 | Connector-dependent shipping surface | Re-propose on concrete need |
| `F090` | Small Ordered Commits (`master:4489`) | Defer | Post-M06 | Connector-dependent shipping surface | Re-propose on concrete need |
| `F091` | Conventional Change Narrative (`master:4501`) | Defer | Post-M06 | Connector-dependent shipping surface | Re-propose on concrete need |
| `F092` | Babysit to Merge-Ready (`master:4516`) | Defer | Post-M06 | Connector-dependent shipping surface | Re-propose on concrete need |
| `F093` | Linear Stack Management (`master:4531`) | Defer | Post-M06 | Connector-dependent shipping surface | Re-propose on concrete need |
| `F094` | Runtime Symptom Forensics (`master:4547`) | Adapt | M02/M03 | Bug workflow + performance evidence preset | Baseline/before-after tests |
| `F095` | Trace Artifact Forensics (`master:4562`) | Adapt | M02/M03 | Bug workflow + performance evidence preset | Baseline/before-after tests |
| `F096` | Performance Baseline (`master:4577`) | Adapt | M02/M03 | Bug workflow + performance evidence preset | Baseline/before-after tests |
| `F097` | Hillclimb Loop (`master:4583`) | Adapt | M02/M03 | Bug workflow + performance evidence preset | Baseline/before-after tests |
| `F098` | One Metric / Target Focus (`master:4598`) | Adapt | M02/M03 | Bug workflow + performance evidence preset | Baseline/before-after tests |
| `F099` | Reject Non-Improving Changes (`master:4611`) | Adapt | M02/M03 | Bug workflow + performance evidence preset | Baseline/before-after tests |
| `F100` | Build a Re-runnable Tool (`master:4627`) | Adapt | M02/M03 | Capability negotiation and reusable artifact policy | Tool availability/fallback tests |
| `F101` | Verification Artifact as Deliverable (`master:4639`) | Adapt | M02/M03 | Capability negotiation and reusable artifact policy | Tool availability/fallback tests |
| `F102` | Automation Pack Concept (`master:4645`) | Adapt | M02/M03 | Capability negotiation and reusable artifact policy | Tool availability/fallback tests |
| `F103` | Tool Capability Discovery (`master:4667`) | Adapt | M02/M03 | Capability negotiation and reusable artifact policy | Tool availability/fallback tests |
| `F104` | Technical Writing Standard (`master:4686`) | Merge | M02/M03 | Existing docs/review/output policy | Audience/output fixtures |
| `F105` | Layered Documentation (`master:4700`) | Merge | M02/M03 | Existing docs/review/output policy | Audience/output fixtures |
| `F106` | Plain-Language Restatement (`master:4713`) | Merge | M02/M03 | Existing docs/review/output policy | Audience/output fixtures |
| `F107` | Audience-Aware Output (`master:4727`) | Merge | M02/M03 | Existing docs/review/output policy | Audience/output fixtures |
| `F108` | Worktree Isolation (`master:4745`) | Merge | M01/M06 | Existing isolation/Safe Patch/rigor constraints | Destructive/isolation tests |
| `F109` | Safe Cleanup (`master:4759`) | Merge | M01/M06 | Existing isolation/Safe Patch/rigor constraints | Destructive/isolation tests |
| `F110` | Destructive Action Barrier (`master:4773`) | Merge | M01/M06 | Existing isolation/Safe Patch/rigor constraints | Destructive/isolation tests |
| `F111` | Risk-Adaptive Rigor (`master:4785`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F112` | Skill Evaluation (`master:4807`) | Merge | M05 | Behavior corpus and versioned rollout | Eval/conformance/rollback suite |
| `F113` | Playbook Evaluation (`master:4815`) | Merge | M05 | Behavior corpus and versioned rollout | Eval/conformance/rollback suite |
| `F114` | Cross-Engine Evaluation (`master:4827`) | Merge | M05 | Behavior corpus and versioned rollout | Eval/conformance/rollback suite |
| `F115` | Regression Test for Agent Behavior (`master:4841`) | Merge | M05 | Behavior corpus and versioned rollout | Eval/conformance/rollback suite |
| `F116` | Workflow Drift Detection (`master:4854`) | Merge | M05 | Behavior corpus and versioned rollout | Eval/conformance/rollback suite |
| `F117` | Versioned Behavior Changes (`master:4870`) | Merge | M05 | Behavior corpus and versioned rollout | Eval/conformance/rollback suite |
| `F118` | Engineering Policy Compiler (`master:4891`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F119` | Capability Negotiation (`master:4911`) | Adapt | M01-M04 | Thin contracts inside existing owners | Contract and scenario tests |
| `F120` | Workflow Optimizer (`master:4924`) | Experiment | M06/M04.2 | Insufficient baseline or proven demand | Explicit promotion gate |
| `F121` | Agent Specialization Profiles (`master:4937`) | Adapt | M01-M04 | Thin contracts inside existing owners | Contract and scenario tests |
| `F122` | Structured Decision Ledger (`master:4954`) | Adapt | M01-M04 | Thin contracts inside existing owners | Contract and scenario tests |
| `F123` | Hypothesis Ledger (`master:4969`) | Adapt | M01-M04 | Thin contracts inside existing owners | Contract and scenario tests |
| `F124` | Rejected Hypothesis Memory (`master:4982`) | Adapt | M01-M04 | Thin contracts inside existing owners | Contract and scenario tests |
| `F125` | Active Invariant Registry (`master:4988`) | Adapt | M01-M04 | Thin contracts inside existing owners | Contract and scenario tests |
| `F126` | Review Panel Consensus Policy (`master:5002`) | Experiment | M06/M04.2 | Insufficient baseline or proven demand | Explicit promotion gate |
| `F127` | Automatic Tool-Build Suggestion (`master:5016`) | Experiment | M06/M04.2 | Insufficient baseline or proven demand | Explicit promotion gate |
| `F128` | Workflow Cost Awareness (`master:5026`) | Merge | M01 | Route/contracts | M01 route fixtures |
| `F129` | Learning Decay (`master:5041`) | Experiment | M06/M04.2 | Insufficient baseline or proven demand | Explicit promotion gate |
| `F130` | Contradiction Detection in Learned Preferences (`master:5054`) | Adapt | M01-M04 | Thin contracts inside existing owners | Contract and scenario tests |

## 23 Playbooks

| ID | Concept and source | Decision | Stream | Existing-owner resolution | Verification / gate |
|---|---|---|---|---|---|
| `PB-U01` | Investigation (`master:14937`) | Merge | M02/M04 | Preset/policy over existing route and continuation | Scenario fixtures |
| `PB-U02` | Bug Fix (`master:14968`) | Merge | M02/M04 | Preset/policy over existing route and continuation | Scenario fixtures |
| `PB-U03` | Performance (`master:14993`) | Adapt | M03/M05 | Artifact/evaluation/domain preset; no engine | Artifact/eval fixtures |
| `PB-U04` | Hillclimb (`master:15019`) | Defer | Post-M06 | Shipping/workspace connector dependency | Concrete-demand gate |
| `PB-U05` | Runtime Forensics (`master:15058`) | Adapt | M03/M05 | Artifact/evaluation/domain preset; no engine | Artifact/eval fixtures |
| `PB-U06` | Trace Forensics (`master:15091`) | Adapt | M03/M05 | Artifact/evaluation/domain preset; no engine | Artifact/eval fixtures |
| `PB-U07` | Feature (`master:15124`) | Merge | M02/M04 | Preset/policy over existing route and continuation | Scenario fixtures |
| `PB-U08` | Refactoring (`master:15147`) | Adapt | M02/M04 | Preset/policy over existing route and continuation | Post-M03 gate; no default before M05 (ADOPTION_MATRIX refactor/migration row) |
| `PB-U09` | Prototype (`master:15175`) | Adapt | M03/M05 | Artifact/evaluation/domain preset; no engine | Artifact/eval fixtures |
| `PB-U10` | Visual Parity (`master:15202`) | Adapt | M03/M05 | Artifact/evaluation/domain preset; no engine | Artifact/eval fixtures |
| `PB-U11` | Authoring a Skill (`master:15233`) | Adapt | M03/M05 | Artifact/evaluation/domain preset; no engine | Artifact/eval fixtures |
| `PB-U12` | Eval (`master:15262`) | Adapt | M03/M05 | Artifact/evaluation/domain preset; no engine | Artifact/eval fixtures |
| `PB-U13` | Babysit (`master:15295`) | Defer | Post-M06 | Shipping/workspace connector dependency | Concrete-demand gate |
| `PB-U14` | Shipping (`master:15327`) | Defer | Post-M06 | Shipping/workspace connector dependency | Concrete-demand gate |
| `PB-U15` | Autonomous Run (`master:15357`) | Defer | M06.2 | Advanced autonomy/program scope | Fault-injected experiment |
| `PB-U16` | Orchestrate (`master:15383`) | Defer | M06.2 | Advanced autonomy/program scope | Fault-injected experiment |
| `PB-U17` | Autopilot Full (`master:15420`) | Defer | M06.2 | Advanced autonomy/program scope | Fault-injected experiment |
| `PB-U18` | Autopilot Stack (`master:15445`) | Defer | M06.2 | Advanced autonomy/program scope | Fault-injected experiment |
| `PB-U19` | Session Pickup (`master:15469`) | Merge | M02/M04 | Preset/policy over existing route and continuation | Scenario fixtures |
| `PB-U20` | Pause Safely (`master:15500`) | Merge | M02/M04 | Preset/policy over existing route and continuation | Scenario fixtures |
| `PB-U21` | Multi-Phase Plan (`master:15523`) | Merge | M02/M04 | Preset/policy over existing route and continuation | Scenario fixtures |
| `PB-U22` | Worktree Cleanup (`master:15548`) | Defer | Post-M06 | Shipping/workspace connector dependency | Concrete-demand gate |
| `PB-U23` | Opening a PR (`master:15577`) | Defer | Post-M06 | Shipping/workspace connector dependency | Concrete-demand gate |

## 24 Explicit Skills

| ID | Concept and source | Decision | Stream | Existing-owner resolution | Verification / gate |
|---|---|---|---|---|---|
| `SK-U01` | poteto-mode (`master:15669`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U02` | how (`master:15696`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U03` | why (`master:15724`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U04` | recall (`master:15755`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U05` | blast-radius (`master:15778`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U06` | architect (`master:15800`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U07` | arena (`master:15826`) | Experiment | M06.1 | Conditional deliberation only | Comparative experiment |
| `SK-U08` | swarm (`master:15852`) | Experiment | M06.1 | Conditional deliberation only | Comparative experiment |
| `SK-U09` | interrogate (`master:15876`) | Experiment | M06.1 | Conditional deliberation only | Comparative experiment |
| `SK-U10` | automate-me (`master:15901`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U11` | make-bot-ui (`master:15926`) | Defer | Post-M06 | Specialized automation UI | Concrete product need |
| `SK-U12` | setup-pstack (`master:15952`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U13` | reflect (`master:15978`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U14` | teach (`master:16011`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U15` | tdd (`master:16036`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U16` | no-comments (`master:16060`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U17` | typescript-best-practices (`master:16084`) | Defer | Domain/optional | Not core workflow | Pack-specific tests |
| `SK-U18` | figure-it-out (`master:16110`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U19` | show-me-your-work (`master:16133`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U20` | create-verification-skill (`master:16156`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U21` | maintain-verification-skill (`master:16181`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |
| `SK-U22` | unslop (`master:16212`) | Defer | Domain/optional | Not core workflow | Pack-specific tests |
| `SK-U23` | bro (`master:16242`) | Defer | Domain/optional | Not core workflow | Pack-specific tests |
| `SK-U24` | technical-writing (`master:16264`) | Adapt | M01-M05 | Internal capability or lens; preserve active-skill cap | Activation/suppression tests |

## 2 Subagent Concepts

| ID | Concept and source | Decision | Stream | Existing-owner resolution | Verification / gate |
|---|---|---|---|---|---|
| `SA-U01` | poteto-agent concept (`master:16345`) | Adapt | M02/M06 | Role/output contract using existing agents | Agent contract and isolation tests |
| `SA-U02` | Comment Sicko concept (`master:16381`) | Adapt | M02/M06 | Role/output contract using existing agents | Agent contract and isolation tests |

## 23 Principles

| ID | Concept and source | Decision | Stream | Existing-owner resolution | Verification / gate |
|---|---|---|---|---|---|
| `PR-U01` | Laziness Protocol (`master:16428`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U02` | Foundational Thinking (`master:16451`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U03` | Redesign from First Principles (`master:16476`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U04` | Attack the Premise (`master:16493`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U05` | Subtract Before You Add (`master:16510`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U06` | Minimize Reader Load (`master:16527`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U07` | Outcome-Oriented Execution (`master:16546`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U08` | Experience First (`master:16564`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U09` | Exhaust the Design Space (`master:16583`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U10` | Build the Lever (`master:16606`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U11` | Model the Domain (`master:16623`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U12` | Boundary Discipline (`master:16640`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U13` | Type System Discipline (`master:16658`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U14` | Make Operations Idempotent (`master:16678`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U15` | Migrate Callers Then Delete Legacy APIs (`master:16697`) | Adapt | M02/M03 | Conditional principle metadata or review lens | Activation/suppression fixture |
| `PR-U16` | Separate Before Serializing Shared State (`master:16717`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U17` | Prove It Works (`master:16734`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U18` | Fix Root Causes (`master:16751`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U19` | Sequence Verifiable Units (`master:16770`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U20` | Test Behavior, Not Implementation (`master:16788`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U21` | Guard the Context Window (`master:16806`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U22` | Never Block on the Human (`master:16826`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |
| `PR-U23` | Encode Lessons in Structure (`master:16847`) | Merge | M01-M05 | Machine-checkable invariant or workflow predicate | Behavioral negative/positive fixture |

## Cross-Part Proposals Without Stable IDs

| Master range | Proposal family | Decision | Destination / boundary |
|---|---|---|---|
| Sections 0–115 | Playbook definitions, composition, PBIR, runtime, state, evidence, learning | Adapt selectively | Two concrete workflows in M02; completion/evidence in M03; persistence in M04; generic PBIR deferred to M06.2 |
| Sections 142–324 | User/project/machine/session scope, storage, resolver, migration | Merge existing project/session behavior; defer speculative hierarchy | Current `.ukit/storage/` and runtime config remain canonical; only evidence-backed deltas in M04 |
| Sections 325–450 | Four roles, routing, escalation, agent schemas | Merge | Existing model-tier and subagent policy in M01/M05; panels in M06.1 |
| Sections 451–548 | Skill uniqueness/router, D0–D4, Arena/Swarm, skill metrics | Adapt | M02 capability policy, M03 design depth, M05 metrics, M06 experiments |
| Sections 549–614 | Full intake, verification bootstrap/drift, autonomy, isolation, external dependencies | Trace and revalidate | Named catalogs above; connector/automation items remain deferred |

## User-Directed Post-Master Extension — M07 UNIC Decision Agent

This section traces the 2026-09-22 user-directed Decision Agent extension and the Astra-Ares-informed refinements. These rows are outside the 202 master-derived items and therefore do not change the decision totals above.

| Extension ID | Concept | Decision | Existing-owner resolution | Verification / gate |
|---|---|---|---|---|
| `EXT-M07-01` | One project-wide Decision Agent | Adapt | Thin typed adapter consumed by canonical owners; no second control plane | M07.1 protocol and ownership tests |
| `EXT-M07-02` | Mandatory atomic preflight before every enabled lane | Merge after core | Route/execution/model owners supply and validate candidates | Preflight-before-lane and no-partial-entry fixtures |
| `EXT-M07-03` | Lane selection through `unic-decision` | Adapt | Existing seven-lane router remains candidate and commit authority | Candidate eligibility and deterministic fallback |
| `EXT-M07-04` | Execution-model selection | Adapt | Existing provider-neutral role map plus host capability map | Cross-engine role/ID compatibility fixtures |
| `EXT-M07-05` | Dynamic reasoning effort | Adapt | Portable `low`/`medium`/`high`/`max`, mapped only to verified host support | Unsupported-pair rejection and lowest-sufficient-effort evaluation |
| `EXT-M07-06` | Rigor, capability and verification selection | Merge | Existing execution, capability and verification owners retain hard floors | Safety/completion negative tests |
| `EXT-M07-07` | Typed choice, noul and score protocol | Adapt | M07 transport/schema adapter; answer calls are data only | Offline parsing, malformed output and zero-dispatch/feed-back tests |
| `EXT-M07-08` | Multilingual checkpoint policy and bounded state | Adapt | Explicit decision endpoint configuration and pre-transport redaction | Language, 1,024/512-token and sensitive-state fixtures |
| `EXT-M07-09` | Decision leases | Adapt from Astra-Ares pattern | Existing continuation/ledger stores compact lease metadata | Reuse and invalidation fixtures |
| `EXT-M07-10` | Cache epochs and cache-safe updates | Adapt | Existing prompt-cache policy plus host adapters | Verified native update or fresh-epoch fallback |
| `EXT-M07-11` | Apply/capture/acknowledge/record sequence | Merge | Host adapters and existing ledger | No applied receipt without fresh native acknowledgement |
| `EXT-M07-12` | One active decision owner per task/turn | Merge | Existing orchestration ownership boundary | Duplicate-owner rejection/serialization |
| `EXT-M07-13` | Complete catalog of consequential AI choices | Merge metadata | Each canonical owner registers stable key, candidates, constraints, fallback, lease and cache sensitivity | CI coverage guard |
| `EXT-M07-14` | Deterministic bootstrap and outage fallback | Merge | Invocation/schema/timeout/circuit/fallback stay deterministic | No recursion, silent substitution or floor bypass |
| `EXT-M07-15` | Astra-Ares patched-Codex/socket/provider architecture | Reject as implementation | Adopt only portable checkpoint, lease, validation, acknowledgement and ownership patterns | No dependency/fork; adapter conformance |
| `EXT-M07-16` | M07 after M01–M05; M06 optional | Merge into delivery order | M05.2 gates M07; promoted M06 choices must join the catalog | Dependency and promotion checks |

## Explicit Rejections and Negative Requirements

| Rejected shape | Reason | Enforced by |
|---|---|---|
| One public command/module per pstack item | Duplicates current owners and creates capability bloat | Architecture ownership map + M02 active-set tests |
| Parallel Adaptive Rigor, Design, Verification, Evidence, Memory, Handoff, or run-state database | Can disagree with canonical UKit policy and split resumable state | Source ownership and consistency tests |
| Always-on design, TDD, agents, review, or broad verification | Violates Fast Path and Ceremony Budget | M01/M02 suppression fixtures |
| Multiple writers in one worktree | Unsafe shared mutation | M06 isolation and serialization tests |
| Automatic mutation of stable policy from one session | Contamination and scope leakage | M04 candidate/promotion contract |
| Build success as universal completion | Does not prove runtime/UI/migration outcomes | M03 artifact completion matrix |
| Provider-specific workflow behavior | Breaks engine neutrality | M05 logical conformance suite |
| Full master injected into runtime prompts | Extreme context pollution and stale research risk | Selective indexed retrieval only |
| Parallel Decision Agent router, verifier, model map, evidence store, memory, handoff, or run-state database | Splits authority from canonical owners | Thin adapter plus owner validators and conformance tests |
| Recursive Decision Agent choice about whether/how to call itself | Infinite regress and non-deterministic bootstrap | Fixed transport/schema/timeout/fallback policy |
| Executing returned decision `tool_calls` or feeding answers back as tool results | Violates typed-decision protocol and may trigger unsafe actions/loops | Parser zero-dispatch/feed-back tests |
| Unproven mid-epoch lane/model/effort switch | May destroy cache identity and misreport applied settings | Verified native cache-safe update or fresh epoch/preflight |

## Coverage Gate

Documentation verification must assert exactly one row for every F001–F130, PB-U01–PB-U23, SK-U01–SK-U24, SA-U01–SA-U02, and PR-U01–PR-U23. New IDs in the master fail coverage until this matrix records a decision, destination, and verification or promotion gate.
