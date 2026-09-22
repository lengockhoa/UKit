# Milestone Task Breakdown

> Execution queue for the sixteen milestones in [`ROADMAP.md`](ROADMAP.md).
> This is not `docs/TASKS.md` and does not assert that implementation has started.

## Task Rules

Implement one milestone at a time unless [`DEPENDENCY_GRAPH.md`](DEPENDENCY_GRAPH.md) explicitly permits parallel fixture work. Before editing, refresh/query the index, read the current owner and tests, revalidate any upstream concept being ported, and record source changes that invalidate this plan. Every milestone includes implementation, targeted tests, negative requirements, mirror/install checks where relevant, and rollback proof.

Task IDs are stable as `<milestone>-T<n>`. A task is complete only with concrete source/test evidence. Design, shadow output, or a checkpoint is not completion of an enforcement task.

## M01.1 — Versioned Resolved-Route Contract

**Deliverable:** additive `ResolvedTaskRoute` v1 with old-consumer compatibility.

| ID | Task | Output | Verification |
|---|---|---|---|
| M01.1-T1 | Inventory every current route producer/consumer and installed mirror | Owner/consumer list and compatibility boundary | Index query plus targeted reads |
| M01.1-T2 | Freeze current golden outputs for all seven modes, informational and delivery routes | Pre-change fixtures | Existing route suite green |
| M01.1-T3 | Define route version, grouped fields and validator in canonical owner | Additive source contract | Unit validation including impossible enums |
| M01.1-T4 | Emit grouped route while retaining required legacy fields | Dual-shape route | Old/new consumer fixtures |
| M01.1-T5 | Add compact serialization whitelist | Bounded adapter/runtime shape | Payload-size and required-field assertions |
| M01.1-T6 | Update shipped route mirror and diagnostics | Equivalent installed output | Consistency + temporary-install smoke |
| M01.1-T7 | Prove rollback by ignoring new fields | Compatibility evidence | Baseline behavior fixture |

Exit evidence: route/contract/consistency suites pass; no mode, mutability, completion, or role behavior changes.

## M01.2 — Shadow R0–R4 and Ceremony Budget

**Deliverable:** deterministic shadow rigor and one compiled budget with reason codes.

| ID | Task | Output | Verification |
|---|---|---|---|
| M01.2-T1 | Inventory contract, step, context, advisor, subagent and escalation knobs | Reconciliation table | Every budget dimension has one authority |
| M01.2-T2 | Mark keys canonical input, derived output, alias or unrelated | Migration map | Config fixtures detect disagreement |
| M01.2-T3 | Add rigor order, default priors and hard minimum risk predicates | Pure classifier | R0–R4 golden cases |
| M01.2-T4 | Compile Ceremony Budget from current owners | One route budget | No duplicate override test |
| M01.2-T5 | Emit stable activation/risk/suppression reason codes | Redacted shadow decision | Snapshot without prompt/source/secret content |
| M01.2-T6 | Add high-risk floors for security, destructive migration, data loss, public contract and foundational runtime | Conservative floor policy | Seeded cases never below required rigor |
| M01.2-T7 | Compare shadow classification to baseline corpus and tune | Difference report | Tiny edits stay R0/R1; false floors bounded |
| M01.2-T8 | Demonstrate flag rollback to current routing | Rollback receipt | Off/shadow behavior tests |

Exit evidence: shadow only; exact production numbers remain unpromoted until M05.

## M01.3 — Fast Path Enforcement

**Deliverable:** R0/R1 follow `Locate → Edit → Targeted Verify → Done` and suppress irrelevant ceremony.

| ID | Task | Output | Verification |
|---|---|---|---|
| M01.3-T1 | Finalize eligibility from target confidence, reversibility, locality and risk absence | Fast Path predicate | Boundary table tests |
| M01.3-T2 | Move cheap preliminary rigor before optional activation | Correct ordering in one router | No skill/subagent activation before budget |
| M01.3-T3 | Enforce context, design, impact, agent, smart, review and verification ceilings | Suppressed expensive capabilities | Operation-count fixtures |
| M01.3-T4 | Preserve write and targeted/sanity completion evidence | Fast Path completion | No read-only “done” and no skipped proof |
| M01.3-T5 | Canary R0, then R1 | Staged config | Baseline ceremony comparison |
| M01.3-T6 | Verify a discovered shared edge exits Fast Path rather than being ignored | Escalation handoff | Hidden-shared scenario |
| M01.3-T7 | Test disable restores existing tiny/local behavior | Rollback | Canary-off fixture |

Exit evidence: no architecture/subagent/smart/broad calls for qualifying R0/R1 tasks.

## M01.4 — Evidence-Driven Escalation

**Deliverable:** monotonic, idempotent transition reducer with selective plan invalidation.

| ID | Task | Output | Verification |
|---|---|---|---|
| M01.4-T1 | Define normalized escalation receipt input and transition table | Reducer contract | Unit transition matrix |
| M01.4-T2 | Implement mode/rigor monotonic checks and event idempotency | Safe reducer | Replay and no-de-escalation tests |
| M01.4-T3 | Recompile remaining budget after transition | Updated route | Consumed budget preserved |
| M01.4-T4 | Invalidate only context/design/verification plans dependent on disproven assumptions | Dependency-aware invalidation | Valid completed receipts retained |
| M01.4-T5 | Wire context and impact signals | First evidence sources | Local-to-shared/public/schema fixtures |
| M01.4-T6 | Wire Safe Patch/diff and verification failure signals | Runtime evidence sources | Unexpected-diff and targeted-failure fixtures |
| M01.4-T7 | Merge repeated debug failure with canonical tier threshold | One retry/escalation policy | No second counter |
| M01.4-T8 | Add compact audit diagnostics and rollback each source independently | Operable rollout | Per-source flag tests |

Exit evidence: deterministic transitions, no run restart, no duplicate event.

## M02.1 — Capability Policy Compiler

**Deliverable:** every optional expensive behavior is required, recommended, or suppressed with evidence.

| ID | Task | Output | Verification |
|---|---|---|---|
| M02.1-T1 | Inventory current skill, agent, impact, design, TDD, review, smart and broad-verification activation points | Capability catalog | No hidden activation path |
| M02.1-T2 | Normalize overlaps into UKit capability IDs | Deduplicated registry | Mapping review against TRACEABILITY |
| M02.1-T3 | Define evidence predicates, conflicts, cost classes and fallbacks | Decision policy | Table-driven predicate tests |
| M02.1-T4 | Emit shadow decisions after preliminary rigor and bounded context | CapabilityPolicy | Every candidate has a reason |
| M02.1-T5 | Preserve current active-skill cap and direct execution bias | Small active set | One-to-three-file scenarios |
| M02.1-T6 | Enforce suppression before activating new capability | Low-risk rollout | R0/R1 ceremony non-regression |
| M02.1-T7 | Add unsupported-machine fallback/blocker behavior | Capability negotiation | Missing browser/tool cases |
| M02.1-T8 | Verify feature flag restores current catalog behavior | Rollback | Off/canary tests |

Exit evidence: no capability name becomes a new top-level engine or public command.

## M02.2 — Root-Cause Bug Workflow

**Deliverable:** bounded root-cause workflow over `find-cause` and existing triage/ledger.

| ID | Task | Output | Verification |
|---|---|---|---|
| M02.2-T1 | Normalize reported symptom, observed/expected behavior and reproducibility class | Bug frame | Deterministic/non-reproducible fixtures |
| M02.2-T2 | Connect index/triage/context outputs to workflow state | Located execution path | Relevant-file/context assertions |
| M02.2-T3 | Add bounded hypothesis records and discriminating checks | Hypothesis ledger | Rejected paths not repeated |
| M02.2-T4 | Require root-cause status or explicit uncertainty before fix claim | Completion input | Guess-edit-done negative fixture |
| M02.2-T5 | Implement smallest-fix transition and same-reproduction after-check | Before/after evidence | Regression turns green after edit |
| M02.2-T6 | Record distinct recovery strategies using existing failure threshold | Bounded recovery | Identical retry is not progress |
| M02.2-T7 | Add shared-runtime, flaky/race, missing-test and non-reproducible cases | Behavioral corpus | Appropriate escalation/fallback |
| M02.2-T8 | Canary workflow and prove fallback to current debug route | Reversible rollout | Flag and state disposal tests |

Exit evidence: completion includes root-cause confidence and proportional regression evidence.

## M02.3 — Issue Implementation Workflow

**Deliverable:** incremental issue workflow spanning existing local/shared/impact lanes.

| ID | Task | Output | Verification |
|---|---|---|---|
| M02.3-T1 | Extract goal, explicit constraints and checkable outcomes | Intent/DoD | Ambiguity remains explicit |
| M02.3-T2 | Locate canonical owner and established analog | Source-backed precedent input | Analog relevance tests |
| M02.3-T3 | Select Fast Path or standard/shared/impact route | Workflow entry | Scope matrix |
| M02.3-T4 | Define smallest coherent implementation slice and per-slice completion | Incremental plan | Each slice yields usable value |
| M02.3-T5 | Integrate conditional M03 design/verification hooks additively | Workflow transitions | Hooks absent/available compatibility |
| M02.3-T6 | Add local, established, new-boundary, shared-mirror, migration, security and cross-engine fixtures | Scenario corpus | Expected rigor/proof |
| M02.3-T7 | Assert no generic playbook/PBIR runtime was introduced | Architecture guard | Import/file ownership review |
| M02.3-T8 | Canary and rollback to current implementation lanes | Reversible rollout | Flag tests |

Exit evidence: small feature work remains lightweight; shared/high-risk work escalates.

## M03.1 — Rigor-Aware Verification and Completion

**Deliverable:** verification depth/evidence classes and artifact-aware completion predicates.

| ID | Task | Output | Verification |
|---|---|---|---|
| M03.1-T1 | Map existing planner modes to depth enum without behavior change | Compatible plan schema | Existing tests unchanged |
| M03.1-T2 | Define evidence classes and relevance/freshness semantics | Evidence contract | Validator tests |
| M03.1-T3 | Compile completion requirements from mode, rigor, invariants, impact and artifact class | CompletionPredicate | Requirement matrix |
| M03.1-T4 | Add artifact detectors/checks incrementally | UI/CLI/runtime/package/migration/perf/security handling | Artifact fixtures |
| M03.1-T5 | Preserve targeted-first and bounded fallback ordering | Planner behavior | Command order tests |
| M03.1-T6 | Add skipped/unsupported/unknown outcomes without fabricated success | Honest degradation | Missing tool/script cases |
| M03.1-T7 | Enforce one artifact class at a time after shadow | Canary gates | Per-class rollback |
| M03.1-T8 | Prove informational/delivery routes acquire no mutation debt | Negative contract | Route-completion tests |

Exit evidence: build-only false completion is rejected where artifact proof is required.

## M03.2 — Precedent, Novelty, and Architecture Signals

**Deliverable:** source-backed signals that distinguish established work from architecture work.

| ID | Task | Output | Verification |
|---|---|---|---|
| M03.2-T1 | Define signal and confidence contracts | Signal registry | Validator tests |
| M03.2-T2 | Reuse analog retrieval for established-precedent evidence | Precedent signal | Same-owner/behavior fixtures |
| M03.2-T3 | Add boundary, state, interface, persistence and cross-engine evidence from index/impact | Novelty signals | Source-backed cases |
| M03.2-T4 | Define bounded `no-precedent-found` versus `index-unavailable` | Honest negative result | Distinction tests |
| M03.2-T5 | Detect materially competing designs, not cosmetic variants | Alternatives evidence | Positive/negative fixtures |
| M03.2-T6 | Feed signals into escalation and capability policy | Integrated route | Precedent lowers, novelty raises |
| M03.2-T7 | Verify keywords nominate but never establish signals | Anti-keyword guard | Vague prompt cases |

Exit evidence: design depth decisions cite index/source evidence.

## M03.3 — Conditional Design and Review

**Deliverable:** D0–D4 depth within task rigor and evidence-weighted review.

| ID | Task | Output | Verification |
|---|---|---|---|
| M03.3-T1 | Add design depth/ceiling to route policy | D0–D4 contract | Rigor-ceiling matrix |
| M03.3-T2 | Implement D0/D1 using direct precedent/trade-off check | Lightweight design modes | R0 no-design and R2 default tests |
| M03.3-T3 | Implement D2 through independent challenge/revision using existing role | Challenged design | Novel/high-impact cases |
| M03.3-T4 | Keep D3 candidate generation and D4 fan-out disabled pending M06 | Safe placeholders/flags | Zero Arena call assertion |
| M03.3-T5 | Separate assumption challenge from adversarial review | Distinct capability decisions | Activation tests |
| M03.3-T6 | Add review finding evidence/applicability/disposition | Review receipts | Invalid finding does not block |
| M03.3-T7 | Add focused/blocking review predicates | Review policy | Security/release versus local cases |
| M03.3-T8 | Verify per-mode rollback | Reversible policy | Current review fallback |

Exit evidence: no independent Design Router or Review Engine exists.

## M04.1 — Compact Resumable Workflow State

**Deliverable:** versioned, bounded, safe continuation across interruption/compaction/handoff.

| ID | Task | Output | Verification |
|---|---|---|---|
| M04.1-T1 | Inventory current route/ledger/stop/compact/handoff fields and liveness constraints | State mapping | Runtime index/read audit |
| M04.1-T2 | Define minimum schema, field/size bounds and redaction | CompactResumableRun | Schema tests |
| M04.1-T3 | Add dual-read and flagged atomic write | Compatibility adapter | Previous/new schema tests |
| M04.1-T4 | Persist route, budget, workflow phase, evidence refs and next action | Minimum resumable state | Interrupt matrix |
| M04.1-T5 | Add bounded decisions/hypotheses/invariants after minimum resume passes | Extended state | Context-size limits |
| M04.1-T6 | Implement source/freshness validation and selective invalidation | Safe resume | Source/index/config change fixtures |
| M04.1-T7 | Wire compaction and handoff to the same logical record | Cross-engine continuity | No duplicate format |
| M04.1-T8 | Prove async locks/deadline safety and serialized writes | Liveness evidence | Race/timeout suites |
| M04.1-T9 | Prove rollback ignores new fields and resumes from old state | Non-destructive rollback | Dual-read tests |

Exit evidence: no repeated completed work, lost required proof, or new state store.

## M04.2 — Candidate Learning and Delta Overlays

**Deliverable:** advisory scoped improvements and reversible approved deltas.

| ID | Task | Output | Verification |
|---|---|---|---|
| M04.2-T1 | Normalize observations from corrections, suppression, escalation, verification gaps and successful precedent | Observation records | Redaction/dedup tests |
| M04.2-T2 | Apply recurrence/evidence threshold through existing proposal flow | LearningCandidate | One session cannot create stable rule |
| M04.2-T3 | Classify session/project/user proposal scope conservatively | Scope result | Leakage matrix |
| M04.2-T4 | Detect conflicts and prefer conditional refinement | Conflict metadata | Minimal confirmation vs production gate case |
| M04.2-T5 | Define narrow overlay operations and base-version validation | DeltaOverlay | No full workflow copy |
| M04.2-T6 | Keep generation report-only, then apply approved deltas only | Promotion gate | Unapproved candidate ignored |
| M04.2-T7 | Add explain/status and rollback behavior | Auditable controls | Remove/disable restores base |
| M04.2-T8 | Defer user-home storage and decay until measured need | Explicit non-change | No new hierarchy/files |

Exit evidence: stable behavior changes only through approved, tested promotion.

## M05.1 — Behavioral Benchmark Corpus

**Deliverable:** deterministic-enough baseline corpus and evaluator self-tests.

| ID | Task | Output | Verification |
|---|---|---|---|
| M05.1-T1 | Define fixture/result schemas using C12 | Loader/comparator | Schema tests |
| M05.1-T2 | Capture pre-enforcement baseline | Baseline artifact | Repeatable run |
| M05.1-T3 | Add R0–R4, informational, delivery and hidden-risk fixtures | Route corpus | Expected labels |
| M05.1-T4 | Add bug/issue/artifact/continuation and negative-requirement fixtures | Outcome corpus | Required evidence labels |
| M05.1-T5 | Add English and Vietnamese variants | Language coverage | Equivalent logical decisions |
| M05.1-T6 | Instrument redacted operation counts and unknown usage | Efficiency data | Missing usage ≠ zero |
| M05.1-T7 | Self-test evaluator with intentionally broken route, irrelevant green check and false completion | Evaluator validity | Failures detected |
| M05.1-T8 | Confirm normal Vitest collection and bounded targeted lane | CI integration | Collection test |

Exit evidence: baseline exists before default policy changes.

## M05.2 — Shadow, Canary, and Adapter Promotion

**Deliverable:** evidence-based stage control, cross-engine conformance and tested rollback.

| ID | Task | Output | Verification |
|---|---|---|---|
| M05.2-T1 | Define project-owned promotion thresholds from baseline | Gate config | No duplicated doc constants |
| M05.2-T2 | Produce redacted shadow diffs and integrated scorecard | Comparison report | Sensitive-data tests |
| M05.2-T3 | Add bounded canary selectors per behavior boundary | Stage controls | Config tests |
| M05.2-T4 | Assert logical conformance across Claude/Codex/OMP adapters | Contract suite | Role/policy equality |
| M05.2-T5 | Test host capability mismatch with explicit fallback | Adapter degradation | No hidden policy branch |
| M05.2-T6 | Add fault injection for index, scripts, tools, failures, state, locks and source changes | Resilience corpus | Escalate/degrade/block safely |
| M05.2-T7 | Verify rollback from each promoted stage/state | Rollback evidence | Prior behavior usable |
| M05.2-T8 | Install in temporary projects and smoke shipped helpers | Distribution proof | Package/install suite |
| M05.2-T9 | Remove/defer behavior that fails net-value gates | Promotion verdict | Decision recorded |

Exit evidence: Fast Path remains fast and supported engines preserve logical contracts.

## M06.1 — Arena, Swarm, and Smart-Judge Experiments

**Deliverable:** narrowly evaluated disabled modes, promoted only on measured net gain.

| ID | Task | Output | Verification |
|---|---|---|---|
| M06.1-T1 | Select concrete task class where strongest stable route has measured gap | Experiment charter | M05 baseline evidence |
| M06.1-T2 | Implement read-only 2–3 candidate Arena behind flag | Candidate mode | Independence/fan-out tests |
| M06.1-T3 | Implement evidence-rubric judge; prohibit majority-only choice | Judge output | Contradiction/malicious finding cases |
| M06.1-T4 | Implement read-only Swarm for 3+ independent lanes | Fact-gathering mode | Information-gain/decomposition tests |
| M06.1-T5 | Enforce ownership, no shared worktree writes and stable fallback | Safety boundary | Conflict/concurrency tests |
| M06.1-T6 | Compare quality/rework/correction against strongest D1/D2 route | Scorecard | Latency/context/call costs included |
| M06.1-T7 | Promote narrowly, leave disabled, or remove | Explicit verdict | Cross-engine and rollback gates |

Exit evidence: exact zero experiment calls/prompt content on R0–R2.

## M06.2 — Dynamic Workflow and Program Orchestration Experiment

**Deliverable:** bounded experiment using known blocks and existing state; no default general engine.

| ID | Task | Output | Verification |
|---|---|---|---|
| M06.2-T1 | Select R3/R4 task class not served by stable workflows | Experiment charter | Demonstrated gap |
| M06.2-T2 | Freeze known block input/output/dependency definitions from M02/M03 | Experimental block catalog | No invented tools/contracts |
| M06.2-T3 | Validate graph for cycles, capabilities, budget, permissions, write ownership, completion and rollback | Composition validator | Invalid graph matrix |
| M06.2-T4 | Execute composed workflow in sandbox fixture | Bounded run | Stable fallback on failure |
| M06.2-T5 | Model multi-task program as routes with dependencies and individual completion | Program graph | Per-task contract tests |
| M06.2-T6 | Add finite attempts, distinct strategies, global no-progress and genuine blocker rules | Recovery boundary | Fault injection |
| M06.2-T7 | Test interruption, worktree conflict, integration failure and stale state | Resilience evidence | Serialized integration |
| M06.2-T8 | Compare with best static workflow and decide promote/defer/remove | Experiment verdict | M05 net-value gate |

Exit evidence: no automatic stable-playbook promotion and no new program-state database.

## Program-Level Completion Tasks

After every implemented milestone, update [`STATUS.md`](STATUS.md), relevant contracts/maps/matrices, and `docs/WORKLOG.md`; run targeted tests first; run consistency/install/liveness suites according to touched surfaces; review for unrelated changes; and record rollback evidence. Before a versioned release, run the repository’s mandatory npm dry-run, publish, and registry equality checks in the same cycle.
