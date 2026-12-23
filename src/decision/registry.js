/**
 * registry.js (TASK-003 / M07)
 *
 * Decision catalog (CONTRACTS.md C17, UNIC_DECISION_SPEC §5). Every
 * consequential nondeterministic AI choice is registered here — or explicitly
 * declared deterministic elsewhere. The registry is metadata consumed by the
 * existing owners; it is NOT a second router and resolves nothing by itself.
 *
 * Module-level functions operate on the default registry preloaded with
 * DECISION_REGISTRY (the shipped initial catalog). `createDecisionRegistry`
 * builds an isolated instance for tests and embedders.
 */

import { VALID_ROUTE_STAGES } from '../core/runtimeConfig.js';

export const DECISION_FAMILIES = new Set([
  'preflight',
  'route',
  'rigor',
  'capability',
  'workflow',
  'verify',
  'review',
  'resume',
  'memory',
  'learn',
  'runtime',
]);

// V5-03/14: 'apply' = the recommendation is safe + reversible and is applied by its owner the
// same turn the answer is available (high-risk guard + confidence threshold still hold);
// 'advisory' = shadow/receipt only. Anything touching publish, auth, data loss or destructive
// operations must stay 'advisory'. `ownerPreference: true` additionally routes near-tied top
// candidates to a simple choice list instead of an auto-apply (decision-accept.mjs).
export const APPLY_CLASSES = new Set(['apply', 'advisory']);

export const DECISION_KINDS = new Set(['choice', 'noul', 'score']);

// How a decision's answer interacts with the cache epoch (C16):
//   frozen-in-epoch        — lane/model: frozen once the epoch opens
//   verified-native-update — effort: may change mid-epoch only via a verified
//                            native update that preserves prefix identity
//   none                   — not part of the cache-sensitive preflight bundle
export const CACHE_SENSITIVITY = new Set([
  'frozen-in-epoch',
  'verified-native-update',
  'none',
]);
// Stable dotted key ending in an explicit schema version: `family.name.vN`.
// Segments allow `[a-z0-9_-]` — registered runtime keys (runtime.stall_action.v1,
// runtime.wake_needed.v1, runtime.safe_retry.v1) use snake_case segments.
const DECISION_KEY_PATTERN = /^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)*\.v[0-9]+$/;

const REQUIRED_STRING_FIELDS = [
  'decisionKey',
  'family',
  'owner',
  'kind',
  'candidatePolicy',
  'probabilityPolicy',
  'fallbackPolicy',
  'telemetryClass',
];

/**
 * The shipped initial catalog (SPEC §5 FR-005). Preflight questions are owned
 * by taskRouting; the rest are registered to their existing owners. All ship
 * at rolloutStage 'off' — deterministic policy stays authoritative until a
 * family stage is promoted in runtime config.
 */
export const DECISION_REGISTRY = Object.freeze([
  {
    decisionKey: 'preflight.execution-lane.v1',
    schemaVersion: 1,
    family: 'preflight',
    owner: 'taskRouting',
    kind: 'choice',
    description: 'Execution lane for the next task boundary, from host-eligible lanes.',
    candidatePolicy: 'host-eligible-lanes',
    hardConstraints: ['lane-eligibility'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-route',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only",
    cacheSensitivity: 'frozen-in-epoch',
    leasePolicy: 'preflight-bundle',
  },
  {
    decisionKey: 'preflight.model-role.v1',
    schemaVersion: 1,
    family: 'preflight',
    owner: 'taskRouting',
    kind: 'choice',
    description: 'Execution model role from the host-declared capability map.',
    candidatePolicy: 'host-model-roles',
    hardConstraints: ['host-capability-map'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'decision-table-v2',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only",
    cacheSensitivity: 'frozen-in-epoch',
    leasePolicy: 'preflight-bundle',
  },
  {
    decisionKey: 'preflight.reasoning-effort.v1',
    schemaVersion: 1,
    family: 'preflight',
    owner: 'taskRouting',
    kind: 'choice',
    description: 'Lowest portable reasoning effort sufficient for the next unresolved work.',
    candidatePolicy: 'host-efforts-intersect-portable',
    hardConstraints: ['model-effort-compatibility'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'decision-table-v2',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only",
    cacheSensitivity: 'verified-native-update',
    leasePolicy: 'preflight-bundle',
  },
  {
    decisionKey: 'preflight.rigor.v1',
    schemaVersion: 1,
    family: 'preflight',
    owner: 'taskRouting',
    kind: 'score',
    description: 'Rigor level r0-r4 inside deterministic floors.',
    candidatePolicy: 'floor-filtered-rigor',
    hardConstraints: ['risk-floor'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-floor',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'preflight-bundle',
  },
  {
    decisionKey: 'preflight.capabilities.v1',
    schemaVersion: 1,
    family: 'preflight',
    owner: 'taskRouting',
    kind: 'choice',
    description: 'Active capability set label from owner-derived bounded sets.',
    candidatePolicy: 'owner-derived-sets',
    hardConstraints: ['capability-availability'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-route',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'preflight-bundle',
  },
  {
    decisionKey: 'preflight.verification-depth.v1',
    schemaVersion: 1,
    family: 'preflight',
    owner: 'taskRouting',
    kind: 'choice',
    description: 'Initial verification posture: sanity | targeted | impact | full.',
    candidatePolicy: 'floor-filtered-depths',
    hardConstraints: ['risk-floor'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-route',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'preflight-bundle',
  },
  {
    decisionKey: 'preflight.lease.v1',
    schemaVersion: 1,
    family: 'preflight',
    owner: 'taskRouting',
    kind: 'choice',
    description: 'Decision lease length from the owner-bounded lease choices.',
    candidatePolicy: 'config-lease-choices',
    hardConstraints: ['lease-choices'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'minimal-lease',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'preflight-bundle',
  },
  {
    decisionKey: 'route.intent-kind.v1',
    schemaVersion: 1,
    family: 'route',
    owner: 'taskRouting',
    kind: 'choice',
    description: 'Intent kind for the route: informational | mutation | investigation | review | delivery.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['lane-eligibility'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-route',
    telemetryClass: 'decision',
    rolloutStage: 'default',
    applyClass: 'apply',
    ownerPreference: true,
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'route.delegation-role.v1',
    schemaVersion: 1,
    family: 'route',
    owner: 'taskRouting',
    kind: 'choice',
    // C89 TASK-005 (SPEC §6 FR-04): owner-bounded role pick inside the typed
    // delegation advice shadow — the model may only answer from the
    // deterministic shortlist the route already derived.
    description: 'Delegation role for a delegated lane: retriever | reasoner | reviewer.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['lane-eligibility', 'risk-floor'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-route',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "no safe runtime toggle maps onto this answer; deterministic risk floor stays authoritative, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'route.rigor.v1',
    schemaVersion: 1,
    family: 'rigor',
    owner: 'taskRouting',
    kind: 'score',
    description: 'R0-R4 rigor recommendation inside deterministic floors.',
    candidatePolicy: 'floor-filtered-rigor',
    hardConstraints: ['risk-floor', 'monotonic-escalation'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-floor',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "no safe runtime toggle maps onto this answer; deterministic risk floor stays authoritative, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'capability.impact.v1',
    schemaVersion: 1,
    family: 'capability',
    owner: 'taskRouting',
    kind: 'noul',
    description: 'P(the impact/blast-radius capability should activate for this task).',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['capability-availability', 'active-set-cap'],
    probabilityPolicy: 'noul-threshold',
    fallbackPolicy: 'deterministic-route',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "active capability set is owned by the deterministic resolver; shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'verify.depth.v1',
    schemaVersion: 1,
    family: 'verify',
    owner: 'verificationPlan',
    kind: 'choice',
    description: 'Verification depth among allowed levels.',
    candidatePolicy: 'floor-filtered-depths',
    hardConstraints: ['required-evidence'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-verification-plan',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "verification depth must never be lowered by a model answer; required-evidence plan stays deterministic",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'uve.add-test.v1',
    schemaVersion: 1,
    family: 'verify',
    owner: 'verificationPlan',
    kind: 'choice',
    description: 'Hidden-dependency test to ADD to a UVE verification plan (add or no_change per candidate test).',
    candidatePolicy: 'plan-universe-tests',
    hardConstraints: ['add-only', 'closed-test-universe'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-uve-plan',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: 'a model answer may only add tests to the plan; it can never remove or skip one, so the deterministic UVE plan stays authoritative',
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'uve.impact.v1',
    schemaVersion: 1,
    family: 'verify',
    owner: 'verificationPlan',
    kind: 'choice',
    description: 'What a change may touch beyond the dependency graph: business areas, hidden consumers, stored data, protection and test coverage.',
    candidatePolicy: 'project-files-and-headings',
    hardConstraints: ['add-only', 'closed-test-universe'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-uve-plan',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: 'a model answer may only add tests to the plan; it can never remove or skip one, so the deterministic UVE plan stays authoritative',
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'resume.next-action.v1',
    schemaVersion: 1,
    family: 'resume',
    owner: 'resumableRun',
    kind: 'choice',
    description: 'Next valid resumable action at a continuation boundary.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['task-boundary', 'source-freshness'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-continuation',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "continuation is owned by the run cursor and source-freshness checks; shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'review.verdict.v1',
    schemaVersion: 1,
    family: 'review',
    owner: 'handoffReview',
    kind: 'choice',
    description: 'Bounded review verdict among APPROVED | APPROVED-WITH-MINOR | CHANGES-REQUESTED | CRITICAL.',
    candidatePolicy: 'fixed-verdict-vocabulary',
    hardConstraints: ['verdict-vocabulary'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-human-review',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "review verdicts stay human/reviewer-owned and are never auto-applied",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'review.finding-bucket.v1',
    schemaVersion: 1,
    family: 'review',
    owner: 'handoffReview',
    kind: 'choice',
    description: 'Triage bucket for one review finding among Act on | Consider | Noted | Dismissed.',
    candidatePolicy: 'fixed-bucket-vocabulary',
    hardConstraints: ['bucket-vocabulary'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-human-review',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "review verdicts stay human/reviewer-owned and are never auto-applied",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'review.panel-verdict.v1',
    schemaVersion: 1,
    family: 'review',
    owner: 'handoffReview',
    kind: 'choice',
    description: 'Aggregated panel verdict for a review artifact.',
    candidatePolicy: 'fixed-verdict-vocabulary',
    hardConstraints: ['verdict-vocabulary'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-human-review',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "review verdicts stay human/reviewer-owned and are never auto-applied",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'workflow.sidecar-lane.v1',
    schemaVersion: 1,
    family: 'workflow',
    owner: 'smallTaskMaintainer',
    kind: 'choice',
    description: 'Bounded decision whether a chore belongs to the sidecar lane.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['lane-eligibility'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-lane-rules',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "sidecar/budget/compact policy keeps deterministic thresholds; no apply consumer, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'workflow.sidecar-risk.v1',
    schemaVersion: 1,
    family: 'workflow',
    owner: 'smallTaskMaintainer',
    kind: 'choice',
    description: 'Bounded risk class for a sidecar candidate (safe/reversible vs escalate).',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['risk-floor'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-lane-rules',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "sidecar/budget/compact policy keeps deterministic thresholds; no apply consumer, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'workflow.routing-needed.v1',
    schemaVersion: 1,
    family: 'workflow',
    owner: 'smallTaskMaintainer',
    kind: 'choice',
    description: 'Whether routing/intent classification is needed for a prompt.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['lane-eligibility'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-route',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "sidecar/budget/compact policy keeps deterministic thresholds; no apply consumer, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'workflow.step-budget.v1',
    schemaVersion: 1,
    family: 'workflow',
    owner: 'smallTaskMaintainer',
    kind: 'choice',
    description: 'Bounded step-budget class for an in-flight task.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['task-boundary'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-budget',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "sidecar/budget/compact policy keeps deterministic thresholds; no apply consumer, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'workflow.compact-now.v1',
    schemaVersion: 1,
    family: 'workflow',
    owner: 'smallTaskMaintainer',
    kind: 'choice',
    description: 'Whether to compact context at the current boundary.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['task-boundary'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-threshold',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "sidecar/budget/compact policy keeps deterministic thresholds; no apply consumer, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'workflow.summarize-vs-keep.v1',
    schemaVersion: 1,
    family: 'workflow',
    owner: 'smallTaskMaintainer',
    kind: 'choice',
    description: 'Summarize vs keep for a stored artifact/message.',
    candidatePolicy: 'owner-shortlist',
    hardConstraints: ['task-boundary', 'source-freshness'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-threshold',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "sidecar/budget/compact policy keeps deterministic thresholds; no apply consumer, shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'memory.relevance.v1',
    schemaVersion: 1,
    family: 'memory',
    owner: 'memoryRecall',
    kind: 'noul',
    description: 'Whether one recalled note answers the query (rerank of the top BM25 candidates; asked once per candidate, wire name carries `#c<n>`). Gated by memory.recall.rerank.stage, CLI path only.',
    candidatePolicy: 'bm25-top-candidates',
    hardConstraints: ['no-new-candidates', 'abstention-unchanged'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'bm25-order',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "recall ordering must not change without measured retrieval; shadow/receipt only",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
  {
    decisionKey: 'learn.candidate-class.v1',
    schemaVersion: 1,
    family: 'learn',
    owner: 'lessonClass',
    kind: 'noul',
    description: 'Whether one mined pattern is a real recurring lesson (asked once per ambiguous candidate, wire name carries `#c<n>`). A low answer can only downgrade a candidate to noise; it never approves or promotes. Gated by decisionPlane.families.learn.stage; session end and `ukit memory learn` only.',
    candidatePolicy: 'ambiguous-mined-patterns',
    hardConstraints: ['no-promotion', 'downgrade-only'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'deterministic-rules',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    applyClass: 'advisory',
    advisoryReason: "lesson classification may only downgrade via deterministic rules; no promotion consumer",
    cacheSensitivity: 'none',
    leasePolicy: 'none',
  },
]);

// Deep-freeze the shipped catalog — entries are shared metadata consumed by
// every registry instance, not scratch space a caller may mutate.
for (const entry of DECISION_REGISTRY) {
  if (Array.isArray(entry.hardConstraints)) Object.freeze(entry.hardConstraints);
  Object.freeze(entry);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateEntry(entry, index, seen) {
  const label = isPlainObject(entry) && typeof entry.decisionKey === 'string'
    ? entry.decisionKey
    : `entry[${index}]`;
  const errors = [];

  if (!isPlainObject(entry)) {
    return [`${label}: entry must be a plain object.`];
  }
  for (const field of REQUIRED_STRING_FIELDS) {
    if (typeof entry[field] !== 'string' || entry[field].length === 0) {
      errors.push(`${label}: ${field} must be a non-empty string.`);
    }
  }
  if (typeof entry.decisionKey === 'string' && entry.decisionKey.length > 0) {
    if (!DECISION_KEY_PATTERN.test(entry.decisionKey)) {
      errors.push(`${label}: decisionKey must be a stable dotted key ending in .vN.`);
    }
    if (seen.has(entry.decisionKey)) {
      errors.push(`${label}: duplicate decisionKey.`);
    }
    seen.add(entry.decisionKey);
  }
  if (!Number.isInteger(entry.schemaVersion) || entry.schemaVersion < 1) {
    errors.push(`${label}: schemaVersion must be a positive integer.`);
  }
  if (typeof entry.family === 'string' && !DECISION_FAMILIES.has(entry.family)) {
    errors.push(`${label}: family must be one of: ${[...DECISION_FAMILIES].join(', ')}.`);
  }
  if (typeof entry.kind === 'string' && !DECISION_KINDS.has(entry.kind)) {
    errors.push(`${label}: kind must be one of: ${[...DECISION_KINDS].join(', ')}.`);
  }
  if (entry.rolloutStage !== undefined && !VALID_ROUTE_STAGES.has(entry.rolloutStage)) {
    errors.push(`${label}: rolloutStage must be one of: ${[...VALID_ROUTE_STAGES].join(', ')}.`);
  }
  if (entry.applyClass !== undefined && !APPLY_CLASSES.has(entry.applyClass)) {
    errors.push(`${label}: applyClass must be one of: ${[...APPLY_CLASSES].join(', ')}.`);
  }
  if (entry.applyClass === 'advisory' && (typeof entry.advisoryReason !== 'string' || entry.advisoryReason.length === 0)) {
    errors.push(`${label}: advisory entry must declare advisoryReason (no apply consumer).`);
  }
  if (entry.applyClass === 'apply' && Array.isArray(entry.hardConstraints)
    && entry.hardConstraints.some((c) => /publish|auth|data-loss|destructive/i.test(c))) {
    errors.push(`${label}: applyClass 'apply' is not allowed with a publish/auth/data-loss/destructive constraint.`);
  }
  if (entry.hardConstraints !== undefined && !Array.isArray(entry.hardConstraints)) {
    errors.push(`${label}: hardConstraints must be an array.`);
  }
  if (entry.cacheSensitivity !== undefined && !CACHE_SENSITIVITY.has(entry.cacheSensitivity)) {
    errors.push(`${label}: cacheSensitivity must be one of: ${[...CACHE_SENSITIVITY].join(', ')}.`);
  }
  return errors;
}

/**
 * Create an isolated decision registry.
 * @param {object[]} [entries] initial entries (defaults to DECISION_REGISTRY)
 */
export function createDecisionRegistry(entries = DECISION_REGISTRY) {
  const list = [];
  const byKey = new Map(); // first registration wins for lookups

  function registerDecision(entry) {
    if (!isPlainObject(entry)) {
      throw new TypeError('registerDecision requires a plain object entry.');
    }
    list.push(entry);
    if (typeof entry.decisionKey === 'string' && !byKey.has(entry.decisionKey)) {
      byKey.set(entry.decisionKey, entry);
    }
    return entry;
  }

  function getDecision(decisionKey) {
    return byKey.get(decisionKey) ?? null;
  }

  function listDecisions({ family = null, stage = null } = {}) {
    return list.filter(
      (entry) =>
        (family === null || entry.family === family) &&
        (stage === null || entry.rolloutStage === stage),
    );
  }

  function validateRegistry() {
    const seen = new Set();
    const errors = list.flatMap((entry, index) => validateEntry(entry, index, seen));
    return { valid: errors.length === 0, errors };
  }

  for (const entry of entries) registerDecision(entry);
  return { entries: list, registerDecision, getDecision, listDecisions, validateRegistry };
}

const defaultRegistry = createDecisionRegistry();

export function registerDecision(entry) {
  return defaultRegistry.registerDecision(entry);
}

export function getDecision(decisionKey) {
  return defaultRegistry.getDecision(decisionKey);
}

export function listDecisions(filter = {}) {
  return defaultRegistry.listDecisions(filter);
}

export function validateRegistry() {
  return defaultRegistry.validateRegistry();
}
