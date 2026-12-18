// execution-contracts.mjs — the single hand-written source of the execution-contract table.
// Standalone runtime module (node built-ins only): ships into user projects.
// src/core/executionContracts.js and route-resolver.mjs re-export / import from here.

export const EXECUTION_MODE_ORDER = [
  'tiny-fix',
  'local-fix',
  'local-build',
  'find-cause',
  'shared-edit',
  'map-impact',
  'review-release',
];

export const EXECUTION_CONTRACTS = {
  'tiny-fix': {
    maxReadPasses: 0,
    maxContextPulls: 0,
    verificationPolicy: 'minimal-or-targeted',
    completionRule: 'never-claim-done-without-write',
    delegationPolicy: 'disallow',
    completionEvidence: ['write-evidence'],
  },
  'local-fix': {
    maxReadPasses: 1,
    maxContextPulls: 1,
    verificationPolicy: 'targeted-if-covered',
    completionRule: 'require-write',
    delegationPolicy: 'disallow',
    completionEvidence: ['write-evidence'],
  },
  'local-build': {
    maxReadPasses: 2,
    maxContextPulls: 1,
    verificationPolicy: 'targeted-if-covered',
    completionRule: 'require-write-and-verification',
    delegationPolicy: 'disallow-by-default',
    completionEvidence: ['write-evidence', 'verification-evidence'],
  },
  'find-cause': {
    maxReadPassesBeforeReassess: 3,
    verificationPolicy: 'root-cause-then-targeted',
    completionRule: 'never-claim-fixed-without-write-and-verification',
    delegationPolicy: 'allow-specialized-debug-lane',
    completionEvidence: ['write-evidence', 'verification-evidence'],
  },
  'shared-edit': {
    maxReadPasses: 2,
    maxContextPulls: 2,
    verificationPolicy: 'targeted-then-widen-on-risk',
    completionRule: 'require-write-and-verification',
    delegationPolicy: 'allow-qualified-sidecar',
    completionEvidence: ['write-evidence', 'verification-evidence'],
    mirrorConsistencyRequired: true,
  },
  'map-impact': {
    maxReadPasses: 3,
    maxContextPulls: 3,
    verificationPolicy: 'impact-first-then-targeted-then-widen-on-risk',
    completionRule: 'require-impact-evidence-before-edit-claim',
    delegationPolicy: 'allow-impact-sidecar',
    completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
    mirrorConsistencyRequired: true,
  },
  'review-release': {
    verificationPolicy: 'evidence-first',
    completionRule: 'report-findings-not-implementation',
    delegationPolicy: 'allow-review-sidecar',
    completionEvidence: ['verification-evidence'],
  },
};

export const MODEL_TIER_BY_CONTRACT = {
  'tiny-fix': 'lite',
  'local-fix': 'code',
  'local-build': 'code',
  'find-cause': 'code',
  'shared-edit': 'code',
  'map-impact': 'code',
  'review-release': 'smart',
};

export const ROUTE_EFFORTS = new Set(['low', 'medium', 'high']);

export const MODEL_TIER_EFFORT = {
  lite: 'low',
  code: 'medium',
  smart: 'medium',
};

/**
 * Resolves {tier, effort, advisoryOnly} for a route. A 'high-risk' floor lifts a Tier 1 chore to the
 * Tier 2 executor (lite→code) and goes no further: smart is the orchestrator / acceptance tier and is
 * reached only through its own contract (review-release) or failure evidence, never through risk, so
 * risk cannot turn the orchestrator into the implementation worker. Risk raises verification rigor
 * (the route's riskFloor / rigor), not the tier ceiling or the effort. Effort is 'high' only with
 * `complexityEvidence`. Unknown mode → {tier:null, effort:null, advisoryOnly:true}. Missing/unknown
 * riskFloor → 'none'. Missing hostCapabilities → advisoryOnly:true (the route text is all the host
 * gets when it cannot bind model and effort).
 */
export function resolveModelTier({
  executionMode = null,
  riskFloor = null,
  hostCapabilities = null,
  complexityEvidence = false,
} = {}) {
  const baseTier = MODEL_TIER_BY_CONTRACT[executionMode] ?? null;
  if (!baseTier) {
    return { tier: null, effort: null, advisoryOnly: true };
  }
  const highRisk = riskFloor?.floor === 'high-risk';
  const tier = highRisk && baseTier === 'lite' ? 'code' : baseTier;
  return {
    tier,
    effort: complexityEvidence === true ? 'high' : MODEL_TIER_EFFORT[tier],
    advisoryOnly: !(hostCapabilities?.canBindModel === true && hostCapabilities?.canBindEffort === true),
  };
}

export const CONTRACT_RISK_PROFILES = {
  'tiny-fix': { riskLevel: 'minimal', contextPolicy: 'confirm-target-only' },
  'local-fix': { riskLevel: 'local', contextPolicy: 'bounded-local' },
  'local-build': { riskLevel: 'local', contextPolicy: 'bounded-with-related-files' },
  'find-cause': { riskLevel: 'investigation', contextPolicy: 'trace-then-bounded-context' },
  'shared-edit': { riskLevel: 'shared', contextPolicy: 'bounded-with-related-tests' },
  'map-impact': { riskLevel: 'wide', contextPolicy: 'impact-map-first' },
  'review-release': { riskLevel: 'release', contextPolicy: 'evidence-review-only' },
};

const CONFIG_EXCLUDED_KEYS = new Set(['modelTier', 'completionEvidence', 'mirrorConsistencyRequired']);

/** The user-facing config subset of a contract: runtime-only bookkeeping keys stripped. */
export function stripContractForConfig(contract = {}) {
  return Object.fromEntries(
    Object.entries(contract).filter(([key]) => !CONFIG_EXCLUDED_KEYS.has(key))
  );
}

export function buildExecutionContract(executionMode = null) {
  if (!executionMode) {
    return null;
  }
  const contract = EXECUTION_CONTRACTS[executionMode];
  if (!contract) {
    return null;
  }
  return { ...contract, modelTier: MODEL_TIER_BY_CONTRACT[executionMode] };
}

/** Config-default shape: contracts without modelTier/completionEvidence/mirror keys. */
export function buildConfigContracts() {
  return Object.fromEntries(
    Object.entries(EXECUTION_CONTRACTS).map(([mode, contract]) => [mode, stripContractForConfig(contract)])
  );
}

// Version of the canonical ExecutionPlan. v1 = contract + task semantics + native; v2 adds plan.goal (classification),
// plan.routing {skills, lane, playbook} and plan.decision (UNIC decision or null). Readers accept every
// version in SUPPORTED_PLAN_VERSIONS (persisted v1 states stay readable).
export const EXECUTION_PLAN_VERSION = 2;
export const SUPPORTED_PLAN_VERSIONS = [1, 2];
export const isSupportedPlanVersion = (version) => SUPPORTED_PLAN_VERSIONS.includes(version);

// Required evidence is DERIVED from the plan + route summary, never stored separately.
// Logic moved verbatim from execution-ledger.mjs requiredEvidence().
export function planRequiredEvidence(plan, routeSummary = {}) {
  routeSummary = routeSummary || {};
  const contractEvidence = plan?.completionEvidence;
  const required = Array.isArray(contractEvidence) && contractEvidence.length > 0
    ? [...contractEvidence]
    : [...(routeSummary.completionState?.missingEvidence || [])];
  const contract = plan;
  const operationOnly = contract?.taskKind === 'OPERATIONAL'
    || (contract?.taskKind === 'CONFIGURATION' && contract.configurationScope === 'external');
  // High riskEscalation re-verifies before completion; stage 'shadow' is advisory-only; a
  // missing/malformed stage fails closed (enforcing).
  if (routeSummary.riskEscalation?.level === 'high' && routeSummary.riskEscalation?.stage !== 'shadow') {
    required.push(operationOnly ? 'operation-verification' : 'verification-evidence');
  }
  // Verification-map recipe evidenceRequired[] joins verbatim; a `|` token is an anyOf list.
  const recipeRequired = routeSummary.verificationRecipe?.evidenceRequired;
  if (Array.isArray(recipeRequired)) {
    for (const item of recipeRequired) {
      if (typeof item === 'string' && item.trim()) required.push(item.trim());
    }
  }
  return [...new Set(required)];
}
