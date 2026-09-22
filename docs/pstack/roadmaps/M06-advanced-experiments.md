# M06 — Advanced Capability Experiments

## Objective and User Value

Test whether rare complex tasks benefit from pstack-inspired multi-candidate design, parallel investigation, smart judging, dynamic workflow composition, or program orchestration—without adding default ceremony or permanent surface area before evidence exists.

## Existing Owner and Baseline

UKit already has selective subagent routing, stable lite/code/smart roles plus vision, escalation, execution ledger, continuation, isolation options, and non-blocking review. M01-M05 add route evidence, budgets, workflows, artifact proof, resumable state, and evaluation.

M06 uses those owners. It must not introduce separate Arena, Swarm, Judge, or Autopilot engines with their own routing, model maps, evidence, or persistence.

## Scope

M06 contains two disabled-by-default experiment groups. The first evaluates deliberation modes: Arena, Swarm, and smart judge. The second evaluates dynamic workflow composition and multi-task/program orchestration.

It does not promote any experiment automatically, permit parallel writes to one worktree, bypass permissions/safety, or turn upstream commands into user-facing UKit commands.

## Entry Gate

M03 design/evidence, M04 continuation, and M05 baseline/promotion gates are complete. R0-R3 default workflows meet quality and cost thresholds. The experiment has a concrete task class where simpler routes show a measured gap. Current upstream implementation and safety assumptions are revalidated.

## Experiment 6.1 — Deliberation Modes

### Arena

Arena generates two or three independent whole-design candidates only when route evidence establishes multiple materially different viable architectures and consequential trade-offs. Candidate inputs share the same facts, constraints, and evaluation rubric. A judge synthesizes; majority vote is not sufficient.

Arena is suppressed when an established precedent exists, the decision is reversible/local, alternatives differ only cosmetically, or the ceremony budget cannot support independent candidates and judgment.

### Swarm

Swarm assigns independent fact-finding lanes across non-overlapping areas, such as distinct subsystems or hypotheses. It is appropriate for broad impact mapping or intermittent failures with at least three independent investigation lanes. It is not used merely to make one agent’s ordinary search parallel.

Workers are read-only by default. Mutating work uses isolated worktrees with explicit ownership and serialized integration, or remains with the main implementer. Multiple writers to one worktree are forbidden.

### Smart judge

The judge receives bounded candidates/findings, shared rubric, source/evidence references, conflicts, cost, and reversibility. It returns selected/synthesized decision, rejected alternatives, uncertainty, and required validation. It cannot waive security, completion, or verification constraints.

### Evaluation

Compare against the strongest single-agent D1/D2 route on architecture correctness, blind spots, implementation rework, human correction, latency, context, subagent calls, and smart calls. Promotion requires a defined task class and net gain; “more analysis” is not success.

## Experiment 6.2 — Dynamic Workflow and Program Orchestration

### Dynamic workflow composition

A composer may assemble existing blocks only when no static bug/issue/refactor/migration policy fits and the task is R3/R4. The composed plan is validated against ceremony budget, permissions, capability availability, write ownership, completion evidence, and finite recovery before execution.

The composer does not invent tools, bypass contract owners, or persist a new stable playbook. Successful repeated compositions become learning candidates for maintainer-reviewed static policy, not automatic promotion.

### Program orchestration

A program is a dependency graph of bounded tasks, each with its own resolved route and completion predicate. Shared contracts, integration order, worktree ownership, rollback, and final verification are explicit. Program state reuses M04 continuation. The main orchestrator coordinates; it does not duplicate each task router.

Finite breakers enforce maximum attempts per failure, distinct recovery strategies, global no-progress detection, and genuine blocker classification. Recap/checkpoint is never completion.

## Capability and Safety Constraints

Experiments run only at R4 or explicitly enabled R3 task classes. Security-sensitive or destructive actions retain existing permission and user-decision barriers. Sensitive-data gates remain fail-closed. Agent outputs are advisory until integrated and verified. Shared writes are serialized. All model choices use stable roles, never provider identity.

## Non-Functional Requirements

Zero default cost when experiments are disabled. Experiment state and telemetry are bounded/redacted. Failure degrades to the best stable workflow. An experiment can be deleted without migrating core route/workflow state. Adapters support equivalent policy or report unsupported capability explicitly.

## Source and Test Surfaces

Likely owners are existing orchestration config, subagent decision policy, agent definitions, design/review capability policy, execution ledger, continuation state, worktree/repo maintenance, and M05 fixtures. Any new module must be a mode implementation behind existing owners, not a top-level control plane.

## Implementation Slices

### 6.1 Deliberation

Implement read-only Arena candidates and judge behind a flag; evaluate. Then add bounded Swarm fact gathering; evaluate. Add isolated mutation only if read-only evidence shows a concrete need and ownership/merge tests pass. Remove modes that fail value gates.

### 6.2 Dynamic/program experiment

Define static block schema from M02/M03, add composition validator, execute in a sandbox fixture, then test dependency/task orchestration and recovery. Keep all behavior opt-in. Do not generalize storage or public commands during the experiment.

## Verification Plan

Use seeded architecture choices with known trade-offs, broad impact maps, flaky fault hypotheses, contradictory candidates, subagent timeout/failure, duplicate findings, malicious or irrelevant recommendations, worktree conflicts, failed integration, stale state, and no-progress loops.

Assert activation evidence, candidate independence, bounded fan-out, serialized writes, judge traceability, fallback to stable workflow, finite stop, and exact absence of experiment calls on R0-R2 fixtures. Run M05 comparative scorecards.

## Acceptance Criteria

- Disabled experiments add zero calls and no default prompt content.
- Arena activates only for demonstrated consequential alternatives.
- Swarm activates only for independent lanes with positive information gain.
- Judge decisions cite evidence and cannot override hard constraints.
- No two agents write the same worktree concurrently.
- Dynamic compositions pass validation before execution.
- Program tasks retain individual route/completion contracts.
- Faults terminate or fall back within finite bounds.
- Only experiments with measured net gain are candidates for promotion.

## Promotion, Rejection, and Rollback

An experiment is promoted only for a narrowly defined task class after M05 gates, maintainer review, cross-engine conformance, and rollback verification. Promotion merges behavior into existing capability/orchestration policy; it does not create a new public engine. Experiments with neutral/negative value are rejected and removed. Rollback disables the flag and returns to the stable route with no state migration.

## Risks

Multi-agent output may increase confidence without correctness; require independent evidence and comparative outcomes. Coordination cost can dominate; enforce information-gain and budget predicates. Dynamic composition can become untestable; limit it to known blocks and validate the graph. Program autonomy can loop or mutate conflicting state; use finite breakers, ownership, isolated worktrees, serialized integration, and stop coordination.

## Companion Implementation References

Use [`../CONTRACTS.md`](../CONTRACTS.md) for the route, capability, evidence, workflow, compact-state, and evaluation boundaries experiments must reuse; [`../IMPLEMENTATION_MAP.md`](../IMPLEMENTATION_MAP.md) for M06 owner constraints; [`../TEST_MATRIX.md`](../TEST_MATRIX.md) for isolation, fault, and zero-default-cost gates; [`../MIGRATION_ROLLBACK.md`](../MIGRATION_ROLLBACK.md) for removable experiment rollout; and [`../TASK_BREAKDOWN.md`](../TASK_BREAKDOWN.md) for M06.1-M06.2 tasks. Ordering and prerequisites are authoritative in [`../DEPENDENCY_GRAPH.md`](../DEPENDENCY_GRAPH.md).

## Deferred Beyond M06

Shipping/PR automation, event automation, global user-home synchronization, broad runtime forensics laboratories, and automatic stable-policy self-modification remain outside the core roadmap unless a concrete requirement and measured value justify a new proposal.
