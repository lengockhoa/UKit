// Single source of truth for UKit execution contracts (WS-D contract table unification).
//
// Every routing decision that is keyed on an execution contract derives from the tables in
// this file:
//   - src/index/taskRouting.js  (in-process routing: contracts + risk profiles + mode order)
//   - src/core/runtimeConfig.js (config defaults: contracts minus runtime-only keys)
//   - templates/ukit/storage/config.json (literal mirror of the config defaults)
//   - templates/.claude/ukit/index/route-task.mjs (shipped standalone CLI: contracts + tiers)
//
// route-task.mjs runs inside target projects and cannot import from src/, so it keeps a
// literal copy — tests/consistency/executionContractSync.test.js locks that copy to these
// tables so the four can never drift again (the local-build completionEvidence drift that
// motivated this module is the failure mode it exists to prevent).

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
    postEditReviewPolicy: 'sidecar-non-blocking',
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
    postEditReviewPolicy: 'sidecar-non-blocking',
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
