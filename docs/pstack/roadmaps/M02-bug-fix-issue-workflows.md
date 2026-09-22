# M02 — Bug Fix & Issue Implementation Workflows

## Objective and User Value

Turn the best pstack workflow ideas into two daily policies—bug fixing and issue implementation—composed from UKit’s current routes, index, impact, skills, verification, and completion behavior. Users continue describing work naturally; no playbook command knowledge is required.

## Existing Owner and Baseline

`src/index/taskRouting.js` already selects `find-cause`, `local-build`, `shared-edit`, and `map-impact`. `src/bug/triageBug.js` provides a triage lane. `resolveContext` and impact modules locate related code and tests. The route catalog activates debugging, testing, review, and implementation skills. Execution contracts already require appropriate write, impact, and verification evidence.

M02 introduces thin workflow-policy data and state transitions consumed by those owners. It does not create a general playbook runtime or duplicate those modules.

## Scope

M02 implements capability activation/suppression policy, a root-cause bug workflow, and an issue implementation workflow. It defines reusable internal blocks only where both workflows need them. It supports dynamic escalation from M01.

It does not implement refactor/migration/release as separate engines, dynamic workflow synthesis, multi-agent Arena/Swarm, or long-lived workflow persistence.

## Entry Gate

M01 route schema, rigor, budget, Fast Path, and transition reducer are stable. Current pstack bug/feature workflow concepts are revalidated upstream. Existing debug and implementation routing fixtures pass.

## Capability Policy Contract

The route’s capability candidates are evaluated after preliminary rigor and bounded source evidence. Each result is one of:

```js
{
  id,
  status: 'required' | 'recommended' | 'suppressed',
  reasonCodes: [],
  evidenceRefs: [],
  estimatedCostClass,
  budgetDecision,
}
```

Required capabilities satisfy hard constraints or completion evidence. Recommended capabilities have evidence of value but are optional within budget. Suppressed capabilities include a reason such as `not-relevant`, `no-activation-evidence`, `budget-exceeded`, `existing-pattern-sufficient`, `scope-too-local`, `overlapping-capability`, or `unsupported-machine-capability`.

Selection respects compatibility and the existing small active-skill limit. Multiple pstack names that produce the same behavior collapse to one capability. For example, explanation/recall concepts use Context & Understanding; cleanup/comment/style concepts become review lenses.

## Bug-Fix Workflow Contract

The workflow is a policy over the `find-cause` and related escalation lanes:

```text
normalize symptom and expected behavior
-> index/triage locate
-> reproduce or classify reproducibility
-> form bounded hypotheses
-> gather discriminating evidence
-> identify root cause or explicit uncertainty
-> smallest correct fix
-> targeted regression verification
-> widen only on impact/failure evidence
-> completion or bounded recovery
```

Each hypothesis stores an identifier, claim, evidence for/against, status, and next discriminating check. The active set is bounded; rejected hypotheses remain compact in run state so failed paths are not repeated. A fix cannot be claimed from a passing build alone. When reproduction is impossible, the outcome must state observed evidence, remaining uncertainty, instrumentation or guard added if appropriate, and the bounded next step.

The existing `debugLoopThreshold` remains canonical for escalation. M02 must not add a second retry counter. Distinct recovery strategies are recorded so retrying the same edit is not counted as progress.

## Issue Implementation Workflow Contract

The workflow is a policy over existing mutation lanes:

```text
extract goal, constraints, and checkable outcome
-> locate owner and established analog
-> resolve rigor and capability policy
-> design only if evidence requires it
-> implement smallest coherent slice
-> targeted verification
-> impact or artifact verification if triggered
-> review if triggered
-> completion evidence
```

A clear local change may enter at implementation and use Fast Path. A normal feature uses the established analog and R2. Shared public/runtime/mirror work escalates to R3. Migration, security, destructive, or foundational work can reach R4. The workflow must support incremental delivery: each slice has a usable output and a completion predicate; it does not require an entire multi-stage program to be built before value appears.

## Internal Blocks

The minimum shared vocabulary is `locate`, `understand-bounded`, `find-precedent`, `form-hypothesis`, `challenge-if-triggered`, `edit`, `verify-targeted`, `verify-impact`, `review-if-triggered`, `record-evidence`, and `complete-or-escalate`. Blocks are semantic policy identifiers, not public skills and not standalone packages. Their inputs/outputs use the resolved route and receipts.

If implementation reveals that static JS policy functions are sufficient, no intermediate representation is added. A PBIR-like schema is deferred until at least three workflows demonstrate duplicated transition logic that typed composition would reduce.

## Non-Functional Requirements

Normal local work adds no mandatory model call. Workflow transitions are deterministic from route state and receipts. Prompts and full source content are not persisted as workflow state. The policies remain language- and provider-neutral. Failed capabilities degrade with an explicit reason and safe fallback rather than silently skipping required proof.

## Source and Test Surfaces

Likely owners include task routing, route catalog, bug triage, context/impact modules, execution contracts, and the installed route helper. A small `workflowPolicies` module may be justified if it only describes reusable transitions and is consumed by the router; it must not own separate risk, verification, model, or completion rules.

Tests should extend router and triage suites and add workflow behavioral fixtures. Exact impact is re-queried before editing.

## Implementation Slices

### 2.1 Capability policy

Inventory current skill/agent/review/verification activation points. Normalize them into capability IDs. Define predicates and conflicts. Emit required/recommended/suppressed decisions in shadow mode, compare with current routes, then enforce budget and suppression. Preserve direct execution for one-to-three-file work.

### 2.2 Bug workflow

Add symptom/outcome normalization, bounded hypothesis state, discriminating checks, recovery-strategy receipts, and explicit uncertain outcome. Wire current triage, related tests, execution ledger, and M01 escalation. Add instrumentation hooks only when reproduction evidence justifies them.

### 2.3 Issue workflow

Add goal/done conditions, established-analog evidence, incremental slices, and conditional calls into M03 design/verification contracts as they become available. Initially reuse current verification plans. Validate local, standard, shared, migration-like, and cross-engine paths.

## Verification Plan

Capability fixtures verify that a button color change suppresses impact, architect, Arena, TDD, broad verify, review, and smart judge; a shared token change activates impact; a public API change requires contract verification; a new architecture boundary recommends design; and unavailable browser/tool capability produces a safe fallback.

Bug fixtures cover syntax/local defects, deterministic regressions, flaky/race signals, shared runtime failures, failures without related tests, non-reproducible reports, failed first fixes, and false “green build” completion. Issue fixtures cover one-line change, two-file local feature, established pattern, new boundary, shared template/source mirror, schema migration, security-sensitive change, and broad ambiguous request.

Verify active capability count, tool/context/subagent/smart usage, transition order, completion receipts, and absence of repeated hypotheses. Run existing route/triage/verification consistency tests.

## Acceptance Criteria

- Bug and issue requests resolve through existing execution lanes.
- Every optional expensive capability has activation or suppression evidence.
- Small work does not gain workflow ceremony beyond M01 budget.
- Bug completion includes root-cause status and regression evidence appropriate to scope.
- Issue completion includes checkable outcome and proportional verification.
- Repeated failures escalate through the existing threshold and distinct recovery policy.
- No generic playbook engine, duplicate retry loop, or cloned pstack command surface is introduced.

## Rollout and Rollback

Ship capability decisions in shadow mode, then enforce suppression before enforcing new activation. Roll out bug workflow first because its root-cause contracts align with existing policy, then issue workflow. A feature flag returns route behavior to pre-M02 while retaining additive diagnostics. Workflow state is versioned and disposable until M04 persistence.

## Risks

Over-normalizing capability IDs could hide useful specialist differences; mitigate by preserving evidence/output contracts while merging only truly overlapping behaviors. Hypothesis bookkeeping could become ceremony; bound it to R2+ investigation and compact it. Goal normalization could over-interpret vague requests; retain explicit uncertainty and let source evidence drive escalation.

## Companion Implementation References

Use [`../CONTRACTS.md`](../CONTRACTS.md) for C03, C07-C09 capability/workflow/hypothesis/decision contracts; [`../IMPLEMENTATION_MAP.md`](../IMPLEMENTATION_MAP.md) for M02 ownership; [`../TEST_MATRIX.md`](../TEST_MATRIX.md) for bug and issue scenario coverage; [`../MIGRATION_ROLLBACK.md`](../MIGRATION_ROLLBACK.md) for policy rollback; and [`../TASK_BREAKDOWN.md`](../TASK_BREAKDOWN.md) for M02.1-M02.3 tasks. Ordering and prerequisites are authoritative in [`../DEPENDENCY_GRAPH.md`](../DEPENDENCY_GRAPH.md).

## Deferred

Artifact-specific completion and design depth are completed in M03. Cross-session workflow persistence belongs to M04. Refactor/migration/release presets should only be added after these two workflows show reusable gaps. Dynamic workflows remain M06 experiments.
