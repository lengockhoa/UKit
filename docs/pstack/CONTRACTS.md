# Contracts and State Schemas

> Status: implementation specification, not current runtime behavior
> Canonical architecture: [`ARCHITECTURE.md`](ARCHITECTURE.md)
> Rule: these are additive contracts owned by existing UKit modules, not a new pstack runtime.

## Contract Conventions

All contracts are plain JSON-compatible data unless an existing owner uses another representation. Required fields are minimal; diagnostic fields are bounded and may be omitted from compact views. Enumerations are provider-neutral. Unknown additive fields must be ignored by older readers. Every persisted record carries `schemaVersion`; every policy-bearing route carries `routeVersion`. Secrets, full prompts, source excerpts, and raw tool output are forbidden in route telemetry and resumable state.

A contract has one canonical owner, one compact serialized form, and source/installed parity tests where a template mirror exists. Documentation examples illustrate shape; runtime constants belong in source/config.

## C01 — ResolvedTaskRoute

**Owner:** `src/index/taskRouting.js`, with execution metadata from `src/core/executionContracts.js`.

```js
{
  routeVersion: 1,
  intent: {
    kind,                  // informational | delivery | mutation | investigation | review
    mutability,            // read-only | mutating | mixed
    goal,
    doneConditions: [],
  },
  target: {
    files: [],
    symbols: [],
    confidence,            // high | medium | low | unknown
  },
  execution: {
    mode,                  // existing seven-lane contract
    rigor,                 // R0 | R1 | R2 | R3 | R4
    phase,
    contractVersion,
    modelTier,             // lite | code | smart; vision remains a capability
  },
  evidence: {
    observations: [],
    riskSignals: [],
    activationReasons: [],
    suppressionReasons: [],
    completionRequirements: [],
  },
  ceremonyBudget,
  capabilityPolicy,
  contextPlan,
  verificationPlan,
  escalation,
  completion,
  continuation,
}
```

Compatibility rules: existing top-level route fields remain readable during migration; informational routes never gain write debt; a compact adapter view may omit verbose evidence but not mode, rigor, required completion evidence, or escalation state.

## C02 — CeremonyBudget

**Owner:** compiled by execution-contract/runtime-config owners. It reconciles existing contract limits, subagent step budgets, context budgets, advisor limits, and escalation controls.

```js
{
  policyVersion,
  rigor,
  limits: {
    maxWorkflowSteps,
    maxContextPulls,
    maxToolCalls,
    maxSubagents,
    maxSmartCalls,
    maxDesignDepth,        // D0-D4
    maxVerificationDepth,
    maxReviewDepth,
    contextCostClass,
    evidenceCostClass,
  },
  consumed: {
    workflowSteps,         // non-negative integer | 'unknown'
    contextPulls,          // non-negative integer | 'unknown'
    toolCalls,             // non-negative integer | 'unknown'
    subagents,             // non-negative integer | 'unknown'
    smartCalls,            // non-negative integer | 'unknown'
  },
  exceptions: [],          // safety-driven BudgetException receipts
}
```

Semantics: limits are ceilings, not quotas. Required safety/evidence may exceed a soft ceiling only with an exception receipt. Hard permission or destructive-action barriers cannot be overridden by budget. Every consumed dimension is either a non-negative integer or the literal `unknown`; missing usage is `unknown`, never zero. Arithmetic for `remaining` is omitted for an unknown dimension rather than inferred.

## C03 — CapabilityDecision and CapabilityPolicy

**Owner:** task routing/route catalog; active skills and agents remain existing mechanisms.

```js
{
  id,
  status,                  // required | recommended | suppressed
  reasonCodes: [],
  evidenceRefs: [],
  estimatedCostClass,
  budgetDecision,          // allowed | denied | exception-required | unsupported
  conflictsWith: [],
  fallbackCapability,
}
```

```js
{
  policyVersion,
  required: [CapabilityDecision],
  recommended: [CapabilityDecision],
  suppressed: [CapabilityDecision],
  activeSkillIds: [],      // still subject to the current small active-set cap
}
```

Required capabilities cannot be silently suppressed. Unsupported machine capabilities yield an explicit fallback or blocker. Equivalent pstack names normalize to one UKit capability ID.

## C04 — EvidenceReceipt

**Owner:** current execution ledger and completion runtime.

```js
{
  receiptVersion: 1,
  id,
  type,                    // source | write | test | runtime | artifact | impact | review | decision
  phase,
  subjectRef,
  operationRef,            // bounded command/check identifier, not raw payload
  outcome,                 // pass | fail | partial | skipped | blocked | unknown
  confidence,              // verified | supported | inferred | unknown
  relevance,               // completion requirement IDs satisfied
  sourceSnapshot,
  redactionClass,
  createdAt,
}
```

Freshness is evaluated against source/config/index/artifact fingerprints. A receipt is evidence only when its outcome and relevance are known. `skipped` requires reason and confidence impact. Full command output belongs in existing bounded logs, not the compact route.

## C05 — EscalationEvent

**Owner:** one transition reducer consumed by router/ledger state.

```js
{
  eventVersion: 1,
  eventId,
  from: { mode, rigor },
  to: { mode, rigor },
  triggerCode,
  evidenceRefs: [],
  sourcePhase,
  invalidatedPlans: [],
  budgetRecompiled: true,
  occurredAt,
}
```

Transitions are monotonic for mutating work. Replaying the same event is idempotent. Escalation preserves valid completed work and invalidates only assumptions/plans downstream of the new evidence. De-escalation requires a new task boundary.

## C06 — VerificationPlan and CompletionPredicate

**Owner:** `src/index/verificationPlan.js`; completion remains in current execution contracts/ledger.

```js
{
  planVersion: 1,
  mode,
  depth,                   // sanity | targeted | impact | broad-relevant | release-critical
  requiredEvidence: [],
  recommendedEvidence: [],
  primaryChecks: [],
  fallbackChecks: [],
  artifactChecks: [],
  escalationTriggers: [],
  stopConditions: [],
}
```

```js
{
  predicateVersion: 1,
  required: [
    { id, evidenceClasses: [], anyOf: [], freshnessPolicy }
  ],
  recommended: [],
  satisfiedBy: {},
  status,                  // pending | satisfied | blocked | invalidated
}
```

Completion requirements compile from mode, rigor, invariants, impact, explicit user constraints, and artifact class. Green unrelated checks do not satisfy a predicate. Runtime/UI/migration/package behavior requires artifact-appropriate evidence when static/build evidence is insufficient.

## C07 — WorkflowRunState

**Owner:** route/continuation state and execution ledger. M02 uses it in-memory; M04 persists its compact form.

```js
{
  workflowVersion: 1,
  workflowId,              // bug-fix | issue-implementation initially
  phase,
  status,                  // pending | running | blocked | failed | completed
  completedBlocks: [],
  currentBlock,
  blockOutputs: {},
  hypotheses: [],
  decisions: [],
  invariants: [],
  evidenceRefs: [],
  unresolvedFailures: [],
  nextAction,
}
```

Blocks are semantic transitions, not public skills. No generic PBIR is introduced until three or more stable workflows demonstrate duplicated graph logic and M06.2 passes its experiment gate.

## C08 — HypothesisRecord

**Owner:** bug/forensics workflow state.

```js
{
  id,
  claim,
  status,                  // proposed | active | supported | rejected | unresolved
  evidenceFor: [],
  evidenceAgainst: [],
  nextDiscriminatingCheck,
  attempts,
}
```

The active set is bounded. Rejected hypotheses remain compact until task completion/resume expiry to prevent repeated dead ends. Attempt counts do not replace the canonical `debugLoopThreshold`.

## C09 — DecisionRecord and InvariantRecord

**Owner:** execution ledger/compact continuation.

```js
{
  id,
  question,
  alternatives: [],
  chosen,
  evidenceRefs: [],
  reasonCode,
  reversible,
  invalidatedBy: [],
}
```

```js
{
  id,
  statement,
  source,                  // user | project | source | policy
  verificationRequirement,
  status,                  // active | satisfied | violated | superseded
}
```

Only consequential decisions are persisted. Invariants are falsifiable and shared with workers; they are not arbitrary prose principles.

## C10 — CompactResumableRun

**Owner:** current continuation, handoff, compaction, execution ledger, and `.ukit/storage/` runtime paths.

```js
{
  schemaVersion,
  taskId,
  taskBoundary,
  route: { routeVersion, mode, rigor, contractVersion },
  budget: { policyVersion, consumed, remaining },
  workflow: { workflowId, workflowVersion, phase, completedBlocks },
  invariants: [],
  hypotheses: [],
  decisions: [],
  evidenceRefs: [],
  escalationHistory: [],
  unresolvedFailures: [],
  nextAction,
  sourceSnapshot,
}
```

Records are bounded, redacted, atomic/serialized, and adapter-neutral. No synchronous filesystem operations are allowed in deadline-guarded hook paths. Source and fresh receipts outrank persisted assumptions.

## C11 — LearningCandidate and DeltaOverlay

**Owner:** existing memory/learning candidate store and promotion flow.

```js
{
  candidateId,
  schemaVersion,
  scope,                   // session | project | user (user only after proven storage need)
  proposalType,            // preference | constraint | overlay | knowledge
  condition,
  proposedDelta,
  evidenceRefs: [],
  confidence,
  conflicts: [],
  status,                  // proposed | approved | rejected | expired
}
```

```js
{
  overlayVersion: 1,
  id,
  scope,
  baseContract,
  baseVersion,
  condition,
  operations: [],          // narrow insert/suppress/replace-field operations
  evidenceRefs: [],
  enabled,
}
```

Stable policy ignores unapproved candidates. An overlay is a delta, never a copied workflow. Base-version mismatch triggers conflict/rebase review. Project constraints outrank user preferences; machine capability is detected reality, not learned preference.

## C12 — EvaluationFixture and EvaluationResult

**Owner:** existing Vitest/fixture/diagnostic infrastructure.

```js
{
  fixtureVersion: 1,
  id,
  language,
  repositoryFixture,
  request,
  sourceReveals: [],
  expected: {
    mutability,
    allowedModes: [],
    rigorRange,
    requiredCapabilities: [],
    suppressedCapabilities: [],
    requiredEvidence: [],
    escalationEvents: [],
    negativeRequirements: [],
  },
}
```

```js
{
  fixtureId,
  policyVersion,
  decisions,
  outcomes,
  operationCounts,
  usage: { status: 'known' | 'unknown', values: {} },
  safetyFindings: [],
  conformanceDiffs: [],
}
```

Fixtures assert logical decisions and evidence, not exact prose. Telemetry contains codes, counts, outcome classes, and timing classes only.

## C13 — DecisionQuestion and DecisionBatch

**Owner:** thin M07 Decision Agent protocol adapter; candidates, constraints, and state remain owned by the calling route/model/workflow/verification owner.

```js
{
  decisionKey,
  schemaVersion,
  family,                  // preflight | route | rigor | capability | workflow | verify | review | resume | learn
  owner,
  kind,                    // choice | noul | score
  instruction,
  candidates: [],          // already shortlisted, hard-safe protocol labels
  hardConstraintRefs: [],
  probabilityPolicyRef,
  fallbackPolicyRef,
}
```

```js
{
  batchVersion: 1,
  batchId,
  boundary,                // preflight | lease-expired | invalidated | phase-boundary | explicit-checkpoint
  stateFingerprint,
  cacheEpoch,
  languageClass,           // english | multilingual | unknown
  checkpoint,
  questions: [DecisionQuestion],
  atomicQuestionGroups: [],
  stateBudget,
}
```

The preflight atomic group contains lane, execution model, reasoning effort, rigor, capabilities, verification posture, and lease. Independent questions batch in one request. The adapter does not choose candidates and cannot execute response `tool_calls`. Bootstrap transport/schema/fallback choices are deterministic and cannot recursively create a question about whether to ask the Decision Agent.

## C14 — DecisionAnswer and DecisionBatchResult

**Owner:** M07 protocol normalization; canonical owners apply accepted answers.

```js
{
  decisionKey,
  schemaVersion,
  kind,
  value,                   // enum label | P(true) | expected ordinal score
  probabilities,
  confidence,              // heuristic diagnostic only
  actProbability,
  calibration,             // eligible | uncalibrated | unknown
  validationStatus,
  fallbackCode,
}
```

```js
{
  batchId,
  checkpoint,
  finishReason,
  status,                  // accepted | partial | abstained | invalid | unavailable | timeout | blocked-sensitive
  answers: [DecisionAnswer],
  requestFingerprint,
  latencyClass,
  circuitState,
}
```

Hard thresholds use raw `probabilities` or noul, never heuristic `confidence`. Names are reconciled exactly; missing, duplicate, unknown, malformed, out-of-enum, and non-finite values invalidate the affected question. A no-tools message-content response is valid only for an explicit health probe.

## C15 — DecisionPreflight and DecisionLease

**Owner:** task routing/execution contracts/model policy, with typed resolution from the Decision Agent.

```js
{
  preflightVersion: 1,
  taskBoundary,
  executionLane,
  executionModelRole,
  executionModelId,
  reasoningEffort,         // portable low | medium | high | max after verified mapping
  rigor,
  activeCapabilities: [],
  verificationDepth,
  lease: {
    unit,                   // generation | semantic-step
    granted,
    remaining,
    invalidationCodes: [],
  },
  hostCapabilityFingerprint,
  cacheEpoch,
  status,                  // proposed | validated | applied | fallback | blocked
}
```

No lane begins until the preflight is validated atomically or a complete deterministic fallback bundle is selected. Model/effort combinations must appear in the host capability map. New user input, failure, model/lane/manual change, changed hard floor, contradictory evidence, source/config revision, or phase boundary invalidates the lease.

## C16 — DecisionApplicationReceipt and CacheEpoch

**Owner:** execution host adapter plus current ledger/continuation owners.

```js
{
  receiptVersion: 1,
  batchId,
  decisionKeys: [],
  selected: { lane, modelRole, modelId, reasoningEffort, lease },
  cacheEpoch: {
    id,
    parentId,
    prefixFingerprint,
    changeMode,             // pre-lane | native-cache-safe | new-epoch
    preservationEvidenceRef,
  },
  hostContextFingerprint,
  confirmation,            // native-context-captured | adapter-applied | fallback-applied
  status,                  // applied | rejected | invalidated | unknown
  evidenceRefs: [],
}
```

The sequence is decide, validate, apply, capture fresh execution context, acknowledge, then log. A suggestion is not `applied`. Cache-sensitive fields are frozen inside an epoch unless a host-specific fixture proves a native update preserves prefix identity. Otherwise a change starts a new epoch. Prefix preservation is not a claim of measured cache-hit or cost savings.

## C17 — DecisionCatalogEntry and ResolutionPolicy

**Owner:** M07 registry metadata consumed by current owners; it is not a second router.

```js
{
  decisionKey,
  schemaVersion,
  family,
  owner,
  kind,
  candidatePolicy,
  hardConstraints: [],
  probabilityPolicy,
  fallbackPolicy,
  telemetryClass,
  rolloutStage,            // off | shadow | canary | default
  cacheSensitivity,
  leasePolicy,
}
```

Every consequential nondeterministic AI choice is registered or explicitly declared deterministic. CI enforces coverage after M07.4. Existing owners remain authoritative for hard eligibility, permissions, safety, transitions, verification requirements, completion, and persistence.

## Versioning and Validation

Additive optional fields retain the current major version. Removing/renaming fields, changing enum meaning, or changing completion semantics requires a new version and compatibility reader. Validators reject impossible combinations such as R0 plus D3, suppressed required evidence, a lower-rigor escalation target, or a completed mutation with no required write evidence.

Every source/template mirror pair gets fingerprint/parity coverage. Persisted-state readers support at least the immediately previous schema during rollout. Unknown newer major versions degrade safely with one actionable diagnostic; they must not be treated as successful completion.
