# M01 — Unified Route, Adaptive Rigor & Fast Path

## Objective and User Value

Extend the current execution-contract ladder so a single route decides both the work lane and the maximum justified ceremony. Tiny work must stay tiny; newly discovered risk must raise rigor without restarting the task.

## Existing Owner and Baseline

The canonical contract owner is `src/core/executionContracts.js`. `src/index/taskRouting.js` selects modes, resolves context, derives verification, and returns route/continuation state. `src/core/runtimeConfig.js` derives config contracts. The installed `template_project/.claude/ukit/index/route-task.mjs` carries a literal mirror protected by consistency tests. Current low-cost behavior already exists in `tiny-fix` and `local-fix`; current escalation exists for repeated debug failure at model-tier level.

This stream extends those owners. It must not add `rigorRouter.js`, another contract registry, another model map, or adapter-specific policy.

## Scope

M01 adds an additive versioned route contract, rigor R0-R4, ceremony budgets, activation/suppression evidence fields, shadow classification, Fast Path enforcement, and monotonic evidence-driven escalation. It includes compact reason codes and cache invalidation rules.

M01 does not implement a general playbook runtime, new public commands, Arena/Swarm, user-global storage, automatic learning, or broad verification changes beyond what Fast Path needs.

## Entry Gate

The local index is fresh. Current routing, execution-contract sync, mapping fingerprint, runtime-config, and installed-helper tests pass. The current pstack source for relevant routing/rigor concepts has been rechecked, or the implementation records that upstream was unavailable and relies only on behavior explicitly specified here.

## Functional Contract

### Resolved route

The existing route result gains a version and these compact logical groups:

```js
{
  routeVersion: 1,
  intent: { kind, mutability, goal, doneConditions: [] },
  execution: {
    mode,
    rigor,
    phase,
    contractVersion,
    modelTier,
  },
  evidence: {
    observations: [],
    riskSignals: [],
    activationReasons: [],
    suppressionReasons: [],
    completionRequirements: [],
  },
  ceremonyBudget: {
    policyVersion,
    rigor,
    limits: {},
    consumed: {},
    exceptions: [],
  },
  capabilityPolicy: {
    policyVersion,
    required: [],
    recommended: [],
    suppressed: [],
    activeSkillIds: [],
  },
  escalation: {
    current: { mode, rigor },
    ceiling,
    triggers: [],
    history: [],
  },
}
```

This stream uses the canonical C01-C05 vocabulary from [`../CONTRACTS.md`](../CONTRACTS.md); compatibility projections may preserve existing top-level fields but must not rename the canonical fields.

M01 may initially emit an empty capability policy for M02 to populate. Existing top-level fields stay available through a compatibility period. Compact route summaries include only fields needed by installed consumers.

### Rigor derivation

Rigor uses current route scores as priors and adds hard evidence predicates. Default mode mapping is `tiny-fix -> R0`, `local-fix -> R1`, `local-build/find-cause -> R2`, `shared-edit/map-impact/review-release -> R3`. R4 requires explicit high-risk evidence; no mode maps to R4 solely by name.

Hard minimum signals include security/auth/secrets, destructive or irreversible migration, data-loss potential, breaking public contract, production-critical release, and foundational cross-engine/runtime architecture. Shared source/template/mirror state and broad schema/state changes impose at least R3. Informational work has R0 cost semantics but no mutation completion contract.

Classifiers emit stable reason codes such as `explicit-local-target`, `shared-impact`, `public-contract`, `schema-change`, `security-sensitive`, `destructive-action`, `cross-engine`, `verification-failure`, `repeat-failure`, `unexpected-diff`, `novel-boundary`, and `established-precedent`.

### Ceremony budget semantics

A budget is a maximum, never a sequence to consume. Safety constraints can override a soft maximum, but the route appends a receipt naming the constraint. Runtime config becomes the canonical mutable source after evaluation; tests should avoid copying numeric values into docs.

R0 permits no subagents, smart calls, architecture phase, broad context, or broad review. R1 suppresses those by default. R2 permits one specialist only on evidence. R3 allows bounded impact/design/review. R4 uses an explicit task plan and remains finite.

### Fast Path

Fast Path eligibility requires an explicit or high-confidence target, small reversible diff, local scope, no public API/schema/migration/shared-state/security signal, and a directly bounded verification option or defensible sanity check.

Fast Path executes:

```text
locate -> edit -> targeted verify -> completion receipt
```

It must not pre-read broad docs, run impact traversal, activate architecture, delegate, invoke smart review, or execute broad verification without an escalation receipt.

### Dynamic escalation

Escalation is monotonic within one mutating run. New evidence can raise rigor, change execution mode, strengthen verification, or enable a capability. It cannot silently lower discovered risk. A new task boundary may classify independently.

Escalation updates only affected downstream plans. Completed safe edits and receipts remain. Context, verification, and capability plans that depended on invalidated assumptions are regenerated. The event records previous/new mode and rigor, evidence code, source phase, invalidated plans, and timestamp only in machine state—not in deterministic model-visible static prompt blocks.

## Non-Functional Requirements

Classification is deterministic for the same normalized inputs and source/index snapshot. Added route output remains compact. Static prompt bytes remain stable and cache-friendly. Policy is provider-neutral. Fast Path adds no mandatory model call. Source/mirror contract drift must fail tests. Security and destructive-action constraints outrank preferences and budgets.

## Source and Test Surfaces

Expected primary sources are `src/core/executionContracts.js`, `src/index/taskRouting.js`, `src/core/runtimeConfig.js`, the installed route helper, and compact route consumers. Tests include `tests/index/taskRouting.test.js`, execution-contract consistency suites, runtime-config tests, mapping fingerprint tests, and new golden rigor/escalation fixtures. Changes to templates require manifest/install parity verification.

Exact files must be reconfirmed through index/impact queries before editing; this list is an orientation aid, not permission for broad edits.

## Implementation Slices

### 1.1 Route contract

Define constants/types through plain JS validation helpers, add `routeVersion`, group new data without removing old fields, update compact serialization whitelist, add old/new consumer fixtures, and lock installed parity. Do not change selection behavior.

### 1.2 Shadow rigor and budget

Inventory and reconcile existing budget controls first: execution-contract read/context limits, `subagents.decisionPolicy.stepBudgets`, code-intelligence budgets, advisor-call limits, and model-tier escalation. Add canonical rigor order and contract metadata to the existing execution-contract owner, then compile one resolved ceremony budget from those owners. Migrate or deprecate overlapping knobs explicitly; do not leave two values governing the same dimension. Derive a shadow result and reason codes after current mode selection. Add high-risk floors and budget validation. Emit diagnostics but do not suppress or activate anything yet. Compare fixtures and tune false positives/negatives.

Shadow telemetry records only bounded reason codes, counters, cost classes, and outcome labels. It must not persist prompt text, command payloads, source excerpts, paths classified as sensitive, or secret-like values; it uses the existing sensitive-data and redaction policy.

### 1.3 Fast Path

Move preliminary rigor resolution before optional skill activation. This may require splitting cheap prompt/target classification from evidence-enriched finalization while retaining one exported router. Enforce R0/R1 budget against context, capability candidates, delegation, review, and verification. Ensure a source-discovered shared edge invokes escalation rather than being ignored.

### 1.4 Runtime escalation

Define receipt input contract, transition reducer, monotonic checks, plan invalidation, compact history, and idempotency. Wire context, impact, diff/Safe Patch, verification, and failure receipts incrementally. Preserve existing tier escalation and make it consume the same transition evidence rather than creating a second loop.

## Verification Plan

Run targeted router/contract tests after every slice. Run consistency tests whenever canonical tables or mirrors change. Add table-driven English and Vietnamese cases for color/label change, local guard, normal feature, deterministic bug, shared runtime, source-template mirror, schema migration, auth/session, release review, pure consultation, and delivery-only requests.

Add transition tests where an initial local target resolves to a shared token; an edit exceeds safe delta; a targeted test fails; two debug loops fail; and source evidence disproves a public-contract assumption. Verify no duplicate escalation event on replay.

Measure route payload size and count activated context/tool/subagent/smart operations in fixture traces. Full broad suite runs only at the integration/release gate according to current project policy.

## Acceptance Criteria

- One canonical route contains both mode and rigor.
- One compiled ceremony budget reconciles existing contract, subagent, context, advisor, and escalation controls; no duplicate knob can silently override it.
- Existing behavior remains compatible before enforcement is enabled.
- R0/R1 tasks follow the Fast Path and show explicit suppression of irrelevant ceremony.
- Hard-risk fixtures cannot remain below their minimum rigor.
- New evidence raises route policy without restarting completed work.
- Informational work carries no write debt.
- No provider identity appears in route decisions.
- No second router, contract table, or model-tier map is introduced.
- Source/installed mirrors and config contracts pass drift guards.

## Rollout and Rollback

Ship route schema and shadow rigor first behind a runtime flag. Record only aggregate/reason telemetry with no prompt or secret content. Enable Fast Path for R0 fixtures, then R1. Enable escalation sources one at a time. Rollback disables enforcement and returns to current mode behavior while retaining additive fields; it must not require data migration.

## Risks

False negatives could leave hidden shared risk on Fast Path; mitigate with hard floors, evidence-enriched second resolution, and seeded transition tests. False positives could recreate ceremony; mitigate with suppression evidence and M05 cost baselines. Mirror drift could make adapters disagree; mitigate by extending existing consistency tests before behavior changes.

## Companion Implementation References

Use [`../CONTRACTS.md`](../CONTRACTS.md) for C01-C05 route, budget, capability, receipt, and escalation schemas; [`../IMPLEMENTATION_MAP.md`](../IMPLEMENTATION_MAP.md) for M01 source/mirror/test ownership; [`../TEST_MATRIX.md`](../TEST_MATRIX.md) for rigor, Fast Path, and escalation scenarios; [`../MIGRATION_ROLLBACK.md`](../MIGRATION_ROLLBACK.md) for shadow/canary compatibility; and [`../TASK_BREAKDOWN.md`](../TASK_BREAKDOWN.md) for M01.1-M01.4 implementation tasks. Ordering and prerequisites are authoritative in [`../DEPENDENCY_GRAPH.md`](../DEPENDENCY_GRAPH.md).

## Deferred

Capability-specific activation belongs to M02. Artifact-aware completion and design depth belong to M03. Persisted escalation history belongs to M04. Exact production budget numbers are promoted only through M05 evaluation.
