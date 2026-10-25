#!/usr/bin/env node
// route-resolver.mjs — shared route resolver (C84 TASK-004, BL-006).
//
// Installed mirror of src/index/routeResolver.js. One resolver computes the
// rich route fields for both router surfaces: the route-task.mjs helper and
// skill-router.sh (which imports this file via pathToFileURL, same pattern as
// cache-utils.mjs). Before this module the hook re-implemented the pipeline
// and emitted zero rigor/fastPath/riskFloor/resumable/decision-shadow fields —
// the router split-brain documented in GAP M03 / GTA §2 KEY FINDING.
//
// This module is deterministic and performs no IO beyond the config object the
// caller hands in — run-log/ledger IO (resumable-run emit, decision-plane
// receipts) stays in route-task.mjs.
//
// Literal copies live here where the canonical file imports src/ modules
// (contract tables from src/core/executionContracts.js, shared-impact patterns
// from src/index/impactCatalog.js). Parity is locked by
// tests/consistency/routeResolverParity.test.js.

import crypto from 'node:crypto';
import * as indexCore from './lib/index-core.mjs';
import { normalizeHistorySignals } from './session-history-extractor.mjs';

const buildRouteSignalText = typeof indexCore.buildRouteSignalText === 'function'
  ? indexCore.buildRouteSignalText
  : (...values) => values
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join('\n')
      .toLowerCase();

// --- M01.1: additive ResolvedTaskRoute v1 (docs/pstack/CONTRACTS.md C01) -------------------
// Emitted only when `routing.routeSchema.stage` (runtime config, default "off") is not
// "off". All fields are additive on top of the existing routeSummary shape — legacy
// top-level fields are never removed or renamed, so older consumers keep working.
export const ROUTE_VERSION = 1;
export const ROUTE_CONTRACT_VERSION = 1;
export const ROUTE_SCHEMA_STAGES = new Set(['off', 'shadow', 'canary', 'default']);
export const ROUTE_INTENT_KINDS = new Set(['informational', 'delivery', 'mutation', 'investigation', 'review']);
export const ROUTE_MUTABILITIES = new Set(['read-only', 'mutating', 'mixed']);
export const ROUTE_RIGOR_LEVELS = new Set(['R0', 'R1', 'R2', 'R3', 'R4']);
export const ROUTE_MODEL_TIERS = new Set(['lite', 'code', 'smart']);
export const ROUTE_RISK_FLOORS = new Set(['none', 'high-risk']);
export const ROUTE_EFFORTS = new Set(['low', 'medium', 'high']);
// SPEC §5 FR-003: fixed table order — codes are emitted and printed in this order.
// The first six raise the floor to 'high-risk'; the last two are informational only.
export const ROUTE_RISK_REASON_CODES = Object.freeze([
  'security-sensitive',
  'shared-impact',
  'public-contract',
  'schema-change',
  'destructive-action',
  'cross-engine',
  'established-precedent',
  'explicit-local-target',
]);
const ROUTE_RISK_FLOOR_RAISING_CODES = new Set(ROUTE_RISK_REASON_CODES.slice(0, 6));
const ROUTE_RISK_ENGINES = ['claude code', 'codex', 'omp'];

// FR-004 (M01.3'): Fast Path eligibility vocabulary. The suppressed list is fixed
// text per SPEC — deliberately not configurable. Reasons are the informational
// risk codes (the last two ROUTE_RISK_REASON_CODES entries) present on the route.
const FAST_PATH_MODES = new Set(['tiny-fix', 'local-fix']);
const FAST_PATH_SUPPRESSED = Object.freeze(['design', 'smart', 'subagents', 'broad-verify']);
const FAST_PATH_REASON_CODES = new Set(ROUTE_RISK_REASON_CODES.slice(6));

// Literal copy of src/core/executionContracts.js EXECUTION_MODE_ORDER — the
// canonical file imports it; parity is locked by routeResolverParity.test.js.
const EXECUTION_MODE_ORDER = [
  'tiny-fix',
  'local-fix',
  'local-build',
  'find-cause',
  'shared-edit',
  'map-impact',
  'review-release',
];

// 'informational' is a real router emission (no completion contract) even though it is
// not part of the seven-lane EXECUTION_MODE_ORDER ladder.
export const ROUTE_EXECUTION_MODES = [...EXECUTION_MODE_ORDER, 'informational'];
const ROUTE_ESCALATION_CEILING = 'review-release';
const ROUTE_GOAL_MAX_LENGTH = 240;

// Decision-shadow families — the deterministic descriptor attached to resolver
// output (and the question list the helper path's shadow hook batches). Kept
// next to the stage resolvers so hook and helper resolve the same stage map.
// BL-017 (SPEC FR-005): extended families — playbook-select, review-trigger,
// cross-check-depth, laneDeepening, verificationDepth. They ship at the
// inherited decision-plane stage (shadow) via resolveDecisionFamilyStage —
// no runtimeConfig schema change.
const DECISION_SHADOW_EXTENDED_FAMILIES = [
  'playbook-select',
  'review-trigger',
  'cross-check-depth',
  'laneDeepening',
  'verificationDepth',
  // BL-019 (SPEC FR-001): measured-vs-static tier A/B — same inherited
  // shadow stage via resolveDecisionFamilyStage, no config schema change.
  'tier-selection',
];
const DECISION_SHADOW_FAMILIES = [
  'route',
  'rigor',
  'resume',
  'verify',
  ...DECISION_SHADOW_EXTENDED_FAMILIES,
];

// Literal copy of src/index/impactCatalog.js SHARED_IMPACT_PATTERNS (regex
// column only — the canonical labels ride classification, not routing).
const SHARED_IMPACT_PATTERNS = [
  /^\.claude\/hooks\//,
  /^\.claude\/ukit\//,
  /^\.codex\//,
  /^src\/index\//,
  /^src\/core\/(runInstallPipeline|applyPlan|buildPlan|diffPlan|metadata|migrateLegacy|uninstall|runtimeConfig|runtimePaths)\.js$/,
  /^src\/core\/(output|token|compact)\//,
  /^template_project\/\.claude\/hooks\//,
  /^template_project\/\.claude\/ukit\//,
  /^manifests\/platform\.full\.yaml$/,
  /^template_project\//,
];

export function isSharedImpactFile(filePath) {
  const normalized = String(filePath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized) {
    return false;
  }
  return SHARED_IMPACT_PATTERNS.some((pattern) => pattern.test(normalized));
}

// Stage keys treat absence as "off" (MIGRATION_ROLLBACK named-keys table). Unknown or
// malformed values degrade to "off" — the conservative reading that keeps the route
// byte-identical to the pre-M01.1 shape.
export function resolveRouteSchemaStage(config = null) {
  const stage = config?.routing?.routeSchema?.stage;
  return ROUTE_SCHEMA_STAGES.has(stage) ? stage : 'off';
}

// FR-002: generic stage resolver — every routing.<key>.stage shares the same
// absent/malformed → 'off' contract. resolveRouteSchemaStage stays as the
// routeSchema-specific spelling of this helper.
export function resolveRouteStage(config = null, key) {
  const stage = config?.routing?.[key]?.stage;
  return ROUTE_SCHEMA_STAGES.has(stage) ? stage : 'off';
}

// Same absent/malformed → 'off' contract as the routing.* stage resolvers; the
// stage key lives under continuity.resumableRun (TASK-001 config block).
export function resolveResumableRunStage(config = null) {
  const stage = config?.continuity?.resumableRun?.stage;
  return ROUTE_SCHEMA_STAGES.has(stage) ? stage : 'off';
}

// decisionPlane stage contract as routing.* stages. `decisionPlane.enabled === false`
// is the global emergency disable and reads as 'off' regardless of stage keys.
export function resolveDecisionPlaneStage(config = null) {
  const plane = config?.decisionPlane;
  if (!plane || typeof plane !== 'object' || plane.enabled === false) return 'off';
  return ROUTE_SCHEMA_STAGES.has(plane.stage) ? plane.stage : 'off';
}

// Per-family override wins over the global stage; absence inherits it.
export function resolveDecisionFamilyStage(config = null, family) {
  const globalStage = resolveDecisionPlaneStage(config);
  const override = config?.decisionPlane?.families?.[family]?.stage;
  return ROUTE_SCHEMA_STAGES.has(override) ? override : globalStage;
}

// Literal copy of src/core/executionContracts.js buildExecutionContract — the
// route-facing contract shape (modelTier merged in). The `const contracts`
// literal is parity-locked to EXECUTION_CONTRACTS + MODEL_TIER_BY_CONTRACT by
// tests/consistency/routeResolverParity.test.js.
export function buildExecutionContract(executionMode = null) {
  if (!executionMode) {
    return null;
  }

  const contracts = {
    'tiny-fix': {
      modelTier: 'lite',
      maxReadPasses: 0,
      maxContextPulls: 0,
      verificationPolicy: 'minimal-or-targeted',
      completionRule: 'never-claim-done-without-write',
      delegationPolicy: 'disallow',
      completionEvidence: ['write-evidence'],
    },
    'local-fix': {
      modelTier: 'code',
      maxReadPasses: 1,
      maxContextPulls: 1,
      verificationPolicy: 'targeted-if-covered',
      completionRule: 'require-write',
      delegationPolicy: 'disallow',
      completionEvidence: ['write-evidence'],
    },
    'local-build': {
      modelTier: 'code',
      maxReadPasses: 2,
      maxContextPulls: 1,
      verificationPolicy: 'targeted-if-covered',
      completionRule: 'require-write-and-verification',
      delegationPolicy: 'disallow-by-default',
      completionEvidence: ['write-evidence', 'verification-evidence'],
    },
    'find-cause': {
      modelTier: 'code',
      maxReadPassesBeforeReassess: 3,
      verificationPolicy: 'root-cause-then-targeted',
      completionRule: 'never-claim-fixed-without-write-and-verification',
      delegationPolicy: 'allow-specialized-debug-lane',
      completionEvidence: ['write-evidence', 'verification-evidence'],
    },
    'shared-edit': {
      modelTier: 'code',
      maxReadPasses: 2,
      maxContextPulls: 2,
      verificationPolicy: 'targeted-then-widen-on-risk',
      completionRule: 'require-write-and-verification',
      delegationPolicy: 'allow-qualified-sidecar',
      completionEvidence: ['write-evidence', 'verification-evidence'],
      mirrorConsistencyRequired: true,
    },
    'map-impact': {
      modelTier: 'code',
      maxReadPasses: 3,
      maxContextPulls: 3,
      verificationPolicy: 'impact-first-then-targeted-then-widen-on-risk',
      completionRule: 'require-impact-evidence-before-edit-claim',
      delegationPolicy: 'allow-impact-sidecar',
      completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
      mirrorConsistencyRequired: true,
    },
    'review-release': {
      modelTier: 'smart',
      verificationPolicy: 'evidence-first',
      completionRule: 'report-findings-not-implementation',
      delegationPolicy: 'allow-review-sidecar',
      completionEvidence: ['verification-evidence'],
    },
  };

  return contracts[executionMode] ? { ...contracts[executionMode] } : null;
}

// Decision table v2 (V3_RESHAPE §5): the contracts table's modelTier column is the
// base row; resolveModelTier adds the (riskFloor, hostCapabilities) columns.
// Deterministic — no registry, no leases, no outbound capability calls.
// Literal mirror of src/core/executionContracts.js resolveModelTier.
// Tier, effort and risk are independent decisions. Effort is Medium for every tier (Low for chores);
// High needs complexity evidence (`complexityEvidence` below), never risk or tier alone.
const MODEL_TIER_EFFORT = {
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
  const baseTier = buildExecutionContract(executionMode)?.modelTier ?? null;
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

// Route-side shadow questions — mirror of the DECISION_REGISTRY entries owned
// by taskRouting outside the preflight bundle (src/decision/registry.js).
// Candidates are protocol-local labels, not user-facing prose.
export const ROUTE_SHADOW_QUESTIONS = Object.freeze([
  {
    decisionKey: 'route.intent-kind.v1',
    family: 'route',
    kind: 'choice',
    instruction: 'Intent kind for the route: informational | mutation | investigation | review | delivery.',
    candidates: ['informational', 'mutation', 'investigation', 'review', 'delivery'],
  },
  {
    decisionKey: 'route.rigor.v1',
    family: 'rigor',
    kind: 'score',
    instruction: 'R0-R4 rigor recommendation inside deterministic floors.',
    candidates: ['r0', 'r1', 'r2', 'r3', 'r4'],
  },
  {
    decisionKey: 'resume.next-action.v1',
    family: 'resume',
    kind: 'choice',
    instruction: 'Next resumable action at the continuation boundary.',
    // deriveNextAction vocabulary (read from source); the rescue-bias override
    // 'execute-current-milestone' can overwrite nextActionType post-derivation —
    // baseline compare then scores 'disagree', which is a real signal, not noise.
    candidates: [
      'ask-user-confirmation',
      'run-primary-verification',
      'run-fallback-verification',
      'pull-indexed-context',
      'read-skill-instructions',
      'inspect-structure',
    ],
  },
  {
    decisionKey: 'verify.depth.v1',
    family: 'verify',
    kind: 'choice',
    instruction: 'Verification depth among allowed levels.',
    candidates: ['sanity', 'targeted', 'impact', 'full'],
  },
  // BL-017 (SPEC FR-005): the five adopted question families — each a
  // deterministic candidate set, shipped at the inherited `shadow` stage via
  // resolveDecisionFamilyStage (no runtimeConfig schema change).
  {
    decisionKey: 'playbook.select.v1',
    family: 'playbook-select',
    kind: 'choice',
    instruction: 'Which playbook row should claim this route — a builtin playbookId, or none.',
    // Built-in playbookId vocabulary (playbook-registry rows whose id is
    // non-null) + 'none' for unrouted/ambiguous prompts. Deterministic set;
    // project/user playbooks still resolve via the registry, not this question.
    candidates: [
      'small-feature',
      'feature-implementation',
      'bug-fix',
      'investigation',
      'runtime-forensics',
      'refactor',
      'performance',
      'architecture-decision',
      'prototype',
      'migration',
      'verification',
      'skill-evaluation',
      'session-pickup',
      'autonomous-run',
      'release',
      'none',
    ],
  },
  {
    decisionKey: 'review.trigger.v1',
    family: 'review-trigger',
    kind: 'choice',
    instruction: 'Pre-Stop review-policy action for this route.',
    // BL-015 five-action enum (evaluateReviewPolicy output vocabulary).
    candidates: [
      'finish',
      'run-targeted-check',
      'independent-review',
      'escalate',
      'inconclusive',
    ],
  },
  {
    decisionKey: 'crosscheck.depth.v1',
    family: 'cross-check-depth',
    kind: 'choice',
    instruction: 'Adaptive cross-check depth for this route.',
    // ARCH §Adaptive Cross-Check depth matrix output enum (BL-016).
    candidates: ['none', 'runnable', 'review-round', 'escalate'],
  },
  {
    decisionKey: 'lane.deepening.v1',
    family: 'laneDeepening',
    kind: 'choice',
    instruction: 'Execution lane after fix-loop escalation deepening.',
    // ROUTE_EXECUTION_MODES lane vocabulary — BL-018 consumes this question as
    // the escalation call-out path.
    candidates: [
      'tiny-fix',
      'local-fix',
      'local-build',
      'shared-edit',
      'map-impact',
      'find-cause',
      'review-release',
    ],
  },
  {
    decisionKey: 'verification.depth.v1',
    family: 'verificationDepth',
    kind: 'choice',
    instruction: 'Verification depth for this route.',
    // ARCH task-contract verificationDepth enum (BL-016 consumer / BL-018
    // escalation verification lane).
    candidates: ['none', 'runnable', 'review-round', 'escalate'],
  },
  // BL-019 (SPEC FR-001): measured-vs-static tier A/B — the shadow model
  // scores its pick against the effective baseline (measuredTier or the
  // static modelTier). 'static' is the "keep the deterministic map" option.
  {
    decisionKey: 'tier.selection.v1',
    family: 'tier-selection',
    kind: 'choice',
    instruction: 'Model tier for this route under the measured-reliability map.',
    candidates: ['lite', 'code', 'smart', 'static'],
  },
  // NOT wired — recorded per migration-backlog review:
  //   capability.impact.v1 — noul kind; no threshold baseline exists on
  //     routeSummary (capabilityPolicy.recommended is unpopulated upstream), so
  //     the question has no comparison value.
  //   learn.candidate-class.v1 — reserved for the memoryV2 `decision` plane
  //     (memoryFlags.js), not the route boundary.
]);

// Only families whose resolved stage is not 'off' get a question.
export function buildShadowDecisionQuestions(config = null) {
  return ROUTE_SHADOW_QUESTIONS
    .filter((q) => resolveDecisionFamilyStage(config, q.family) !== 'off')
    .map(({ family, ...question }) => question);
}

// FR-003 (M01.2'): derive the additive riskFloor from hard signals. Codes are
// collected in ROUTE_RISK_REASON_CODES table order; the floor is 'high-risk' iff
// any of the first six (floor-raising) codes fired — informational codes never
// raise it. Detectors read the normalized signal text (same source the mode
// ladder uses) plus the raw target path and context preview.
export function deriveRiskFloor({
  promptText = '',
  commandText = '',
  targetFile = null,
  executionMode = null,
  activeSkillIds = [],
  contextPreview = null,
  riskSignals = [],
} = {}) {
  const signalText = buildRouteSignalText(promptText, commandText);
  const target = String(targetFile || '');
  const skillIds = Array.isArray(activeSkillIds) ? activeSkillIds : [];
  const codes = [];
  if (
    /\b(auth|security|token|permission|secret|credential|password|vulnerab|exploit|xss|injection)\b/i.test(signalText)
    || skillIds.includes('discover-security')
  ) {
    codes.push('security-sensitive');
  }
  if (isSharedImpactFile(targetFile) || executionMode === 'shared-edit' || executionMode === 'map-impact') {
    codes.push('shared-impact');
  }
  if (
    /(^|\/)(package\.json|manifests\/|.*\.d\.ts$|api\/|openapi|swagger)/i.test(target)
    || /\b(public api|breaking change|api contract|semver)\b/i.test(signalText)
  ) {
    codes.push('public-contract');
  }
  if (
    /(^|\/)(migrations?|db|database|prisma|schema)/i.test(target)
    || /\b(migration|migrate|schema|alter table|add column|drop column)\b/i.test(signalText)
  ) {
    codes.push('schema-change');
  }
  if (/\b(delete|drop|truncate|destroy|wipe|uninstall|rm -rf|purge)\b/i.test(signalText)) {
    codes.push('destructive-action');
  }
  const engineHits = ROUTE_RISK_ENGINES.filter(
    (name) => new RegExp(`\\b${name}\\b`, 'i').test(signalText),
  ).length;
  if (
    /\bcross[- ]engine\b|\ball engines\b/i.test(signalText)
    || engineHits >= 2
    || /^template_project\/\.(claude|codex|omp)\//i.test(target)
  ) {
    codes.push('cross-engine');
  }
  if ((contextPreview?.analogFiles?.length ?? 0) > 0 || (contextPreview?.styleFiles?.length ?? 0) > 0) {
    codes.push('established-precedent');
  }
  if (target && !isSharedImpactFile(targetFile)) {
    codes.push('explicit-local-target');
  }
  // TASK-004: externally supplied risk signals merge into the same table order —
  // invalid codes are ignored, duplicates collapse.
  const merged = [
    ...codes,
    ...(Array.isArray(riskSignals) ? riskSignals : [])
      .filter((code) => ROUTE_RISK_REASON_CODES.includes(code)),
  ];
  const orderedCodes = [...new Set(merged)]
    .sort((a, b) => ROUTE_RISK_REASON_CODES.indexOf(a) - ROUTE_RISK_REASON_CODES.indexOf(b));
  return {
    floor: orderedCodes.some((code) => ROUTE_RISK_FLOOR_RAISING_CODES.has(code)) ? 'high-risk' : 'none',
    codes: orderedCodes,
  };
}

// Route-line segment (FR-003): on 'high-risk' only the floor-raising codes print;
// on 'none' the informational codes do. Empty list → no segment at all.
export function formatRiskFloorSegment(riskFloor = null) {
  if (!riskFloor) {
    return null;
  }
  const printed = riskFloor.floor === 'high-risk'
    ? riskFloor.codes.filter((code) => ROUTE_RISK_FLOOR_RAISING_CODES.has(code))
    : riskFloor.codes;
  return printed.length > 0 ? `risk=${riskFloor.floor}(${printed.join(',')})` : null;
}

// FR-001 (M01.2' limits fragment): compile the contract's numeric budget keys
// into an advisory map. Only finite numbers survive — a non-numeric or missing
// key is simply absent. Zero is a real budget ("no read passes"), never
// filtered. Same key set as the ceremonyBudget.limits builder below.
export function deriveCeremonyLimits(executionContract = null) {
  if (executionContract === null || typeof executionContract !== 'object') {
    return {};
  }
  return Object.fromEntries(
    ['maxReadPasses', 'maxContextPulls', 'maxReadPassesBeforeReassess']
      .filter((key) => Number.isFinite(executionContract[key]))
      .map((key) => [key, executionContract[key]]),
  );
}

// Route-line segment (FR-002): fixed reads,ctx,reassess order; only present
// keys print. Empty/absent map → null so the segment never appears.
export function formatLimitsSegment(limits = null) {
  if (limits === null || typeof limits !== 'object') {
    return null;
  }
  const parts = [
    ['reads', 'maxReadPasses'],
    ['ctx', 'maxContextPulls'],
    ['reassess', 'maxReadPassesBeforeReassess'],
  ]
    .filter(([, key]) => Number.isFinite(limits[key]))
    .map(([label, key]) => `${label}:${limits[key]}`);
  return parts.length > 0 ? `limits=${parts.join(',')}` : null;
}

// FR-004 (M01.3'): Fast Path eligibility predicate. Returns null when no riskFloor
// was supplied — eligibility must never be derived without the floor check, so a
// missing floor means "not computed", not "none". Eligible iff the lane is
// tiny-fix/local-fix, exactly one local target is known, the floor is 'none',
// a bounded verification path exists (targeted commands or the tiny-fix
// 'minimal-or-targeted' contract policy), and the target is not shared-impact.
export function deriveFastPath({
  executionMode = null,
  targetFile = null,
  riskFloor = null,
  verificationRecommendation = null,
  contextPreview = null,
} = {}) {
  if (!riskFloor) {
    return null;
  }
  const reasons = (riskFloor.codes ?? []).filter((code) => FAST_PATH_REASON_CODES.has(code));
  // C91-022 (W3-TR2): the shared-impact veto must consult the same target that
  // granted locality — the explicit targetFile, else the single primaryTarget.
  const localTarget = targetFile || (contextPreview?.primaryTargets?.length === 1
    ? contextPreview.primaryTargets[0]
    : null);
  const hasLocalTarget = Boolean(localTarget);
  const hasBoundedVerification = (verificationRecommendation?.commands?.length ?? 0) > 0
    || buildExecutionContract(executionMode)?.verificationPolicy === 'minimal-or-targeted';
  const eligible = FAST_PATH_MODES.has(executionMode)
    && hasLocalTarget
    && riskFloor.floor === 'none'
    && hasBoundedVerification
    && !isSharedImpactFile(localTarget);
  return {
    eligible,
    suppressed: eligible ? [...FAST_PATH_SUPPRESSED] : [],
    reasons,
  };
}

// Route-line segment (FR-004): emitted only for eligible routes — ineligible
// routes keep the routeSummary.fastPath field for telemetry but stay silent.
export function formatFastPathSegment(fastPath = null) {
  if (!fastPath?.eligible) {
    return null;
  }
  const reasons = fastPath.reasons?.length ? ` (${fastPath.reasons.join(',')})` : '';
  return `fastPath=on | suppress: ${FAST_PATH_SUPPRESSED.join(',')}${reasons}`;
}

// A bare delivery command ("push this to git", "đẩy bộ này lên git") performs no
// repository mutation the ledger could ever receipt. With no edit/review/debug/build
// signal present, routing it to an investigation lane fabricates write debt and the
// completion gate then demands an edit that cannot exist. Extracted from
// deriveExecutionMode so the C01 intent.kind mapping can reuse the identical predicate
// (delivery-only → 'delivery') instead of duplicating the regexes.
export function isDeliveryOnlyRequest({ signalText = '', scores = {}, targetFile = null } = {}) {
  const signalRaw = String(signalText || '').toLowerCase();
  const deliveryWordSignal = /\bgit\s+push\b/.test(signalRaw)
    || /\bpush\b[^\n]{0,60}\b(?:git|github|gitlab|remote|origin|repo)\b/.test(signalRaw)
    || /\b(?:git|github|gitlab|remote|origin|repo)\b[^\n]{0,60}\bpush\b/.test(signalRaw)
    || /\bday\b(?:\s+\S+){0,3}?\s+len\b/.test(signalRaw);
  return deliveryWordSignal
    && scores.editCertainty === 0
    && !scores.implementSignal
    && !scores.reviewSignal
    && !scores.debugSignal
    && !scores.failureSignal
    && !scores.impactSignal
    && !scores.buildSignal
    && !scores.directTransformSignal
    && !scores.smallFixSignal
    && !scores.sharedRisk
    && !targetFile;
}

// @decision-point route.intent-kind.v1 — intent kind is a registered
// consequential decision (DECISION_REGISTRY); this deterministic mapping is
// its fallback policy implementation.
// CONTRACTS.md "Intent vocabulary mapping": taskType informs mode priors, not
// intent.kind; intentMode maps to kind as question/explanation → informational,
// ship/deliver → delivery, code change → mutation, root-cause/diagnosis →
// investigation, review/audit → review.
function deriveRouteIntentKind({ executionMode = null, intentMode = null, deliveryOnly = false } = {}) {
  if (executionMode === 'find-cause') return 'investigation';
  if (executionMode === 'review-release') return 'review';
  if (executionMode === 'informational') return deliveryOnly ? 'delivery' : 'informational';
  if (executionMode) return 'mutation';
  if (intentMode === 'review-specific') return 'review';
  if (intentMode === 'debug-specific') return 'investigation';
  if (intentMode === 'implement-specific' || intentMode === 'docs-specific') return 'mutation';
  return 'informational';
}

// Existing read-only vs mutating classification: only the informational lane carries
// no write debt; every contract lane is mutating.
function deriveRouteMutability(executionMode = null) {
  return executionMode && executionMode !== 'informational' ? 'mutating' : 'read-only';
}

function compactRouteGoal(text = '') {
  const goal = String(text || '').trim();
  if (!goal) return null;
  return goal.length > ROUTE_GOAL_MAX_LENGTH ? `${goal.slice(0, ROUTE_GOAL_MAX_LENGTH)}…` : goal;
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

// Completion contract for a lane. Informational routes carry no completion debt;
// every contract lane returns the still-missing evidence classes plus a reason.
export function buildCompletionState({ executionMode = null, verificationRecommendation = null, executionContract = null } = {}) {
  if (!executionMode || executionMode === 'informational') {
    return null;
  }

  const contract = executionContract || buildExecutionContract(executionMode);
  const missingEvidence = [...(contract?.completionEvidence ?? [])];
  const requiresVerification = missingEvidence.includes('verification-evidence');
  if (
    requiresVerification
    && verificationRecommendation
    && !(verificationRecommendation.commands?.length || verificationRecommendation.fallbackCommands?.length)
  ) {
    missingEvidence.push('verification-plan');
  }

  let reason = 'completion evidence is still required';
  if (['tiny-fix', 'local-fix', 'local-build', 'shared-edit'].includes(executionMode)) {
    reason = 'implement request has not produced an edit yet';
  } else if (executionMode === 'review-release') {
    reason = 'review/release evidence is still required before final claim';
  } else if (executionMode === 'map-impact') {
    reason = 'impact evidence is still required before safe completion claim';
  }

  return {
    claimAllowed: false,
    missingEvidence,
    reason,
  };
}

// Builds the additive C01 groups for one resolved route. rigor stays null until
// M01.2 derives it; ceremonyBudget/capabilityPolicy are empty shaped objects M02/M01.2
// populate; escalation.current mirrors the selected mode.
export function buildResolvedRouteFields({
  routingContext = {},
  activeSkillIds = [],
  executionMode = null,
  executionContract = null,
  completionState = null,
  riskFloor = null,
  escalationTriggers = [],
} = {}) {
  // Decision table v2 (FR-001/FR-002): tier + effort resolve together from the
  // contract lane and the additive riskFloor. The router cannot observe host
  // binding capabilities, so the emitted pair is advisory text by definition.
  const tierDecision = resolveModelTier({ executionMode, riskFloor });
  const signalText = buildRouteSignalText(routingContext.promptText, routingContext.commandText);
  const deliveryOnly = isDeliveryOnlyRequest({
    signalText,
    scores: routingContext.executionScores ?? {},
    targetFile: routingContext.targetFile ?? null,
  });
  return {
    routeVersion: ROUTE_VERSION,
    intent: {
      kind: deriveRouteIntentKind({
        executionMode,
        intentMode: routingContext.intentMode ?? null,
        deliveryOnly,
      }),
      mutability: deriveRouteMutability(executionMode),
      goal: compactRouteGoal(routingContext.lastExplicitUserPromptText ?? routingContext.promptText),
      doneConditions: [],
    },
    execution: {
      mode: executionMode,
      rigor: null,
      riskFloor: riskFloor?.floor ?? null,
      phase: null,
      contractVersion: ROUTE_CONTRACT_VERSION,
      modelTier: tierDecision.tier,
      effort: tierDecision.effort,
    },
    evidence: {
      observations: [],
      riskSignals: riskFloor?.codes ?? [],
      activationReasons: [],
      suppressionReasons: [],
      completionRequirements: unique(completionState?.missingEvidence ?? []),
    },
    ceremonyBudget: {
      policyVersion: ROUTE_CONTRACT_VERSION,
      rigor: null,
      limits: riskFloor
        ? Object.fromEntries(
            ['maxReadPasses', 'maxContextPulls', 'maxReadPassesBeforeReassess']
              .filter((key) => typeof executionContract?.[key] === 'number')
              .map((key) => [key, executionContract[key]]),
          )
        : {},
      consumed: {},
      exceptions: [],
    },
    capabilityPolicy: {
      policyVersion: ROUTE_CONTRACT_VERSION,
      required: [],
      recommended: [],
      suppressed: [],
      activeSkillIds: unique(activeSkillIds),
    },
    escalation: {
      current: { mode: executionMode, rigor: null },
      ceiling: ROUTE_ESCALATION_CEILING,
      triggers: unique(escalationTriggers),
      history: [],
    },
  };
}

// Plain-JS validator for the additive C01 groups. Returns { valid, errors }; it never
// throws and never inspects legacy fields — old consumers may carry anything else.
export function validateResolvedRoute(route = null) {
  const errors = [];
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isObject(route)) {
    return { valid: false, errors: ['route must be an object.'] };
  }
  if (route.routeVersion !== ROUTE_VERSION) {
    errors.push(`routeVersion must be ${ROUTE_VERSION}.`);
  }
  if (!isObject(route.intent)) {
    errors.push('intent must be an object.');
  } else {
    if (!ROUTE_INTENT_KINDS.has(route.intent.kind)) {
      errors.push(`intent.kind must be one of: ${[...ROUTE_INTENT_KINDS].join(', ')}.`);
    }
    if (!ROUTE_MUTABILITIES.has(route.intent.mutability)) {
      errors.push(`intent.mutability must be one of: ${[...ROUTE_MUTABILITIES].join(', ')}.`);
    }
    if (route.intent.goal !== null && typeof route.intent.goal !== 'string') {
      errors.push('intent.goal must be a string or null.');
    }
    if (!Array.isArray(route.intent.doneConditions)) {
      errors.push('intent.doneConditions must be an array.');
    }
  }
  if (!isObject(route.execution)) {
    errors.push('execution must be an object.');
  } else {
    if (route.execution.mode !== null && !ROUTE_EXECUTION_MODES.includes(route.execution.mode)) {
      errors.push(`execution.mode must be null or one of: ${ROUTE_EXECUTION_MODES.join(', ')}.`);
    }
    if (route.execution.rigor !== null && !ROUTE_RIGOR_LEVELS.has(route.execution.rigor)) {
      errors.push(`execution.rigor must be null or one of: ${[...ROUTE_RIGOR_LEVELS].join(', ')}.`);
    }
    if (route.execution.riskFloor !== null && !ROUTE_RISK_FLOORS.has(route.execution.riskFloor)) {
      errors.push(`execution.riskFloor must be null or one of: ${[...ROUTE_RISK_FLOORS].join(', ')}.`);
    }
    if (route.execution.contractVersion !== ROUTE_CONTRACT_VERSION) {
      errors.push(`execution.contractVersion must be ${ROUTE_CONTRACT_VERSION}.`);
    }
    if (route.execution.modelTier !== null && !ROUTE_MODEL_TIERS.has(route.execution.modelTier)) {
      errors.push(`execution.modelTier must be null or one of: ${[...ROUTE_MODEL_TIERS].join(', ')}.`);
    }
    if (route.execution.effort !== null && route.execution.effort !== undefined
      && !ROUTE_EFFORTS.has(route.execution.effort)) {
      errors.push(`execution.effort must be null or one of: ${[...ROUTE_EFFORTS].join(', ')}.`);
    }
  }
  if (!isObject(route.evidence)) {
    errors.push('evidence must be an object.');
  } else {
    for (const key of ['observations', 'riskSignals', 'activationReasons', 'suppressionReasons', 'completionRequirements']) {
      if (!Array.isArray(route.evidence[key])) {
        errors.push(`evidence.${key} must be an array.`);
      }
    }
    if (Array.isArray(route.evidence.riskSignals)
      && route.evidence.riskSignals.some(
        (code) => typeof code !== 'string' || !ROUTE_RISK_REASON_CODES.includes(code),
      )) {
      errors.push(`evidence.riskSignals entries must be one of: ${ROUTE_RISK_REASON_CODES.join(', ')}.`);
    }
  }
  if (!isObject(route.ceremonyBudget)) {
    errors.push('ceremonyBudget must be an object.');
  } else {
    if (route.ceremonyBudget.rigor !== null && !ROUTE_RIGOR_LEVELS.has(route.ceremonyBudget.rigor)) {
      errors.push(`ceremonyBudget.rigor must be null or one of: ${[...ROUTE_RIGOR_LEVELS].join(', ')}.`);
    }
    if (!isObject(route.ceremonyBudget.limits)) {
      errors.push('ceremonyBudget.limits must be an object.');
    }
    if (!isObject(route.ceremonyBudget.consumed)) {
      errors.push('ceremonyBudget.consumed must be an object.');
    }
    if (!Array.isArray(route.ceremonyBudget.exceptions)) {
      errors.push('ceremonyBudget.exceptions must be an array.');
    }
  }
  if (!isObject(route.capabilityPolicy)) {
    errors.push('capabilityPolicy must be an object.');
  } else {
    for (const key of ['required', 'recommended', 'suppressed', 'activeSkillIds']) {
      if (!Array.isArray(route.capabilityPolicy[key])) {
        errors.push(`capabilityPolicy.${key} must be an array.`);
      }
    }
  }
  if (!isObject(route.escalation)) {
    errors.push('escalation must be an object.');
  } else {
    if (!isObject(route.escalation.current)) {
      errors.push('escalation.current must be an object.');
    } else {
      if (route.escalation.current.mode !== null && !ROUTE_EXECUTION_MODES.includes(route.escalation.current.mode)) {
        errors.push(`escalation.current.mode must be null or one of: ${ROUTE_EXECUTION_MODES.join(', ')}.`);
      }
      if (route.escalation.current.rigor !== null && !ROUTE_RIGOR_LEVELS.has(route.escalation.current.rigor)) {
        errors.push(`escalation.current.rigor must be null or one of: ${[...ROUTE_RIGOR_LEVELS].join(', ')}.`);
      }
    }
    if (!Array.isArray(route.escalation.triggers)) {
      errors.push('escalation.triggers must be an array.');
    }
    if (!Array.isArray(route.escalation.history)) {
      errors.push('escalation.history must be an array.');
    }
  }
  return { valid: errors.length === 0, errors };
}

// Compact serialization whitelist (C01 compatibility rule): adapter/runtime consumers
// get a bounded view that may omit verbose evidence but never mode, rigor, required
// completion evidence, or escalation state. Returns null for legacy (stage-off)
// summaries so compact output stays byte-identical when the schema stage is off.
export function compactResolvedRoute(routeSummary = null) {
  if (!routeSummary || typeof routeSummary !== 'object' || routeSummary.routeVersion == null) {
    return null;
  }
  return {
    routeVersion: routeSummary.routeVersion,
    intent: routeSummary.intent ?? null,
    execution: routeSummary.execution ?? null,
    evidence: {
      completionRequirements: unique(routeSummary.evidence?.completionRequirements ?? []),
    },
    ceremonyBudget: routeSummary.ceremonyBudget ?? null,
    capabilityPolicy: routeSummary.capabilityPolicy ?? null,
    escalation: routeSummary.escalation ?? null,
  };
}

// The logical task boundary is the explicit user prompt — a new prompt means a
// new task, so the persisted record resets instead of merging stale plans.
// Hashed: prompt text never persists (C10 redaction contract).
export function resumableTaskBoundary(routingContext = {}) {
  const text = String(
    routingContext.lastExplicitUserPromptText ?? routingContext.promptText ?? '',
  ).trim();
  return text
    ? crypto.createHash('sha256').update(text).digest('hex').slice(0, 32)
    : 'no-prompt';
}

// TASK-007 (BL-009): the escalation-trigger projection the playbook registry's
// discriminators consume — the floor-raising risk codes that fired, in
// ROUTE_RISK_REASON_CODES table order. Extracted so both the resolver and the
// registry derive the identical trigger set from one riskFloor result.
export function deriveEscalationTriggers(riskFloor = null) {
  return Array.isArray(riskFloor?.codes)
    ? riskFloor.codes.filter((code) => ROUTE_RISK_FLOOR_RAISING_CODES.has(code))
    : [];
}


// --- TASK-004 (BL-006): the shared resolver entry point -----------------------
// One call derives the full deterministic field set both router surfaces emit:
// the helper path folds it into routeSummary inside buildRouteSummary, the hook
// path merges it into skill-router-state.json + route-audit entries. Same
// input → same output on every lane — that is the split-brain fix.
//
// rigor stays the deterministic rigor level the route emits — null today (no
// R-derivation exists yet); both paths now agree on null instead of the hook
// silently omitting the field. `resolved` carries the C01 groups when
// routeSchema.stage != 'off'. `decisionShadow` is the resolved stage map — the
// helper's async receipt still rides routeSummary.decisionPlane separately.
// `resumable` is the deterministic C10 boundary descriptor; the run-record IO
// stays in emitResumableRun on the helper path.
export function deriveRouteFields({
  promptText = '',
  commandText = '',
  targetFile = null,
  intentMode = null,
  taskType = null,
  executionMode = null,
  riskSignals = [],
  activeSkillIds = [],
  verificationRecommendation = null,
  contextPreview = null,
  executionScores = {},
  lastExplicitUserPromptText = null,
  // BL-013: precomputed bounded session-history struct (the caller runs the
  // extractor — resolution itself stays IO-free). Normalized into the
  // counters/enums-only shape; non-struct input stays null so the field is
  // additive-nullable on the route record.
  historySignals = null,
  config = null,
} = {}) {
  const routingContext = {
    promptText,
    commandText,
    targetFile,
    intentMode,
    taskType,
    executionMode,
    executionScores,
    lastExplicitUserPromptText,
  };

  // FR-003 (M01.2'): riskFloor is emitted whenever ANY of rigor/fastPath/
  // escalation stages is on — fastPath/escalation consumers read it even when
  // routeSchema is off. All three off → null, byte-identical route.
  const riskStageOn = ['rigor', 'fastPath', 'escalation']
    .some((key) => resolveRouteStage(config, key) !== 'off');
  const riskFloor = riskStageOn
    ? deriveRiskFloor({
        promptText,
        commandText,
        targetFile,
        executionMode,
        activeSkillIds,
        contextPreview,
        riskSignals,
      })
    : null;

  // FR-004 (M01.3'): fastPath is emitted whenever its own stage is on — the
  // field is always set then (eligible or not) so telemetry/harness can read it.
  const fastPathStage = resolveRouteStage(config, 'fastPath');
  const fastPath = fastPathStage !== 'off'
    ? {
        eligible: false,
        suppressed: [],
        reasons: [],
        ...deriveFastPath({
          executionMode,
          targetFile,
          riskFloor,
          verificationRecommendation,
          contextPreview,
        }),
        stage: fastPathStage,
      }
    : null;

  // Deterministic escalation triggers: the floor-raising codes that fired.
  // TASK-007's playbook discriminator reads these; history/state-driven
  // escalation stays in the route helpers.
  const escalationTriggers = deriveEscalationTriggers(riskFloor);

  // M01.1 C01 groups — present only when routing.routeSchema.stage != 'off'.
  const executionContract = buildExecutionContract(executionMode);
  const completionState = buildCompletionState({
    executionMode,
    verificationRecommendation,
  });
  const resolved = resolveRouteSchemaStage(config) !== 'off'
    ? buildResolvedRouteFields({
        routingContext,
        activeSkillIds,
        executionMode,
        executionContract,
        completionState,
        riskFloor,
        escalationTriggers,
      })
    : null;

  // M04.1: the deterministic half of the resumable-run emit — stage + task
  // boundary. The C10 record IO stays in emitResumableRun; the hook surfaces
  // the identical boundary so ledger rows can correlate both paths.
  const resumable = {
    stage: resolveResumableRunStage(config),
    taskBoundary: resumableTaskBoundary(routingContext),
  };

  // M07: the resolved decision-plane stage map. The async shadow receipt never
  // travels through the resolver — only the deterministic stage descriptor.
  // SPEC §8 names this output key `decisionShadowFields`; consumers surface it
  // as `decisionShadow`.
  const decisionShadowFields = {
    stage: resolveDecisionPlaneStage(config),
    familyStages: Object.fromEntries(
      DECISION_SHADOW_FAMILIES.map((family) => [
        family,
        resolveDecisionFamilyStage(config, family),
      ]),
    ),
  };
  // BL-013 merge call-site: the bounded counters/enums struct rides the route
  // record additively — emitted into route state on both surfaces and into the
  // decisions.tsv feature packet by the route helpers. Null when the caller
  // has no transcript or supplies a non-struct value.
  const historySignalsField = normalizeHistorySignals(historySignals);

  return {
    rigor: resolved?.execution?.rigor ?? null,
    fastPath,
    riskFloor,
    resumable,
    escalationTriggers,
    decisionShadowFields,
    historySignals: historySignalsField,
    resolved,
  };
}

// What exactly was ordered, so a receipt for a DIFFERENT verb/service/probe cannot discharge it.
// Unnamed specifics stay empty (any proven receipt of the domain counts); named ones are required.
const NOT_A_SERVICE = new Set(['it', 'this', 'that', 'them', 'the', 'all', 'everything', 'service', 'services', 'again', 'now', 'to', 'and', 'then']);
function nativeOperationGoal(domain, actionable, text) {
  const goal = { domain, target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [] };
  const clauses = actionable.join(' . ');
  if (domain === 'git-integrity') {
    const verbs = [...clauses.matchAll(/\bgit\s+(push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b/g)].map((m) => m[1]);
    if (/\bpush\s+(?:to\s+)?origin\b/.test(clauses)) verbs.push('push');
    goal.requiredTargets = [...new Set(verbs)];
    goal.check = /\bfsck\b/.test(text) ? 'fsck' : /\bdiff\s+--check\b/.test(text) ? 'diff-check' : null;
    return goal;
  }
  const services = [...clauses.matchAll(/\b(?:restart|redeploy|deploy|khoi dong lai|trien khai)\s+(?:the\s+|lai\s+)?([a-z0-9][\w.-]*)/g)]
    .map((m) => m[1]).filter((name) => !NOT_A_SERVICE.has(name));
  goal.requiredTargets = [...new Set(services)];
  const probePath = text.match(/(?:^|\s)(\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*)/)?.[1] || null;
  const probeStatus = text.match(/\b(?:returns?|returning|responds?(?:\s+with)?|http|status(?:\s+code)?)\s+([1-5]\d\d)\b/)?.[1] || null;
  if (probePath || probeStatus) goal.probe = { path: probePath, status: probeStatus };
  return goal;
}

// Task semantics are independent of source execution strategy and observed progress.
// P1-A (forensic false block): the clause splitter below cuts at commas, so a negation only reached the
// FIRST item of an enumeration ("Do not implement fixes, modify source code, restart services, ...") and
// the later items became actionable orders (MIXED + service-runtime). English negators now scope to the
// sentence end (', and'/', or' continue the list; a bare 'and <verb>' or but/then starts a new clause);
// Vietnamese negators scope to the sentence end as well. Noun uses of verbs ("write/verification advisory", "each proposed
// fix", "state change") name things, not orders. Neutralised spans become blanks, never new orders.
const NON_ORDER_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|restart|sua|viet|chinh|them|tao|xoa';
// Declared verification purpose ("Mục tiêu: xác nhận ...", "Goal: verify ..."). Under that declaration a
// conditional repair/release branch ("Nếu phát hiện lỗi ... sửa ...", "Neu co source fix ... publish") is a
// branch the check MAY take, not an unconditional order, and disposable test-project setup ("Tạo project thử
// nghiệm độc lập") is scaffolding of the check. Unconditional orders in the same request keep blocking.
const VERIFICATION_GOAL = /(?:^|\n)[ \t*#_-]*(?:muc tieu|goal|purpose|objective)\s*:[^\n]*\b(?:xac nhan|verify|confirm|kiem tra|validate|double-?check|re-?run)\b/;
const CONDITIONAL_BRANCH = /(?:^|\n|\.\s+)[ \t]*(?:\d+[.)]\s*)?(?:neu\s+(?:phat hien\s+(?:false-block|loi|bug|defect)|co\s+(?:source fix|sua doi))|if\s+(?:(?:a\s+)?(?:bug|defect|failure)\s+is\s+found|(?:you\s+)?find\s+(?:a\s+)?(?:bug|defect)))\b[^\n]*?(?=\.\s+|$|\n)/g;
const GOAL_LABEL = /\b(?:muc tieu|goal|purpose|objective)\s*:/g;
const DISPOSABLE_SETUP = /\b(?:tao|create)\s+(?:mot\s+)?(?:project|du an)\s+(?:thu nghiem|test|disposable|doc lap)\b(?:\s+(?:doc lap|independent))?/g;
// Round-2b (FS-01 B5): a bare "no <verb>, <verb>, ..." enumeration names operations that are NOT
// ordered ("no commit, release, publish"). The clause splitter cuts at commas, so without this the
// tails ("release", "publish") would look like separate imperative clauses to the request-wide order
// guard. Only a "no"-headed verb list is consumed; a real order never starts with "no". Built lazily
// because ORDER_VERBS is declared below this function.
const noVerbList = () => new RegExp(`\\bno\\s+(?:${ORDER_VERBS})\\b(?:\\s*,\\s*(?:${ORDER_VERBS})\\b)*`, 'g');
function neutralizeNonOrders(text) {
  let source = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  if (VERIFICATION_GOAL.test(source)) source = source.replace(GOAL_LABEL, ' ').replace(CONDITIONAL_BRANCH, '\n').replace(DISPOSABLE_SETUP, ' ');
  return source.replace(noVerbList(), ' ')
    // A list item that DESCRIBES test cases ("Negative controls: yêu cầu thực sự chỉnh config/restart/deploy ...") is
    // specification of the work, not an order; it runs to the next bullet or blank line.
    .replace(/^[ \t]*(?:[-*+\u2022]|\d+[.)])[ \t]*(?:negative|positive)\s+controls?\b[^\n]*(?:\n(?![ \t]*(?:[-*+\u2022]|\d+[.)])|[ \t]*\n)[^\n]*)*/gm, ' ')
    // A header that negates the list under it ("Authorization ... không cho phép:", "Prohibitions:", "not allowed:")
    // makes every bullet an item of the prohibition, not an order.
    .replace(/(?:^|(?<=[.;][ \t]))[^.;\n]*\b(?:khong\s+(?:cho\s+phep|duoc|lam)|(?:does|do|did|is|are)\s+not\s+(?:allow|permit|authori[sz]e)\w*|not\s+(?:allowed|permitted|authori[sz]ed)|prohibitions?|prohibited(?:\s+actions?)?|forbidden(?:\s+actions?)?|banned|must\s+not\s+do)\s*:[ \t]*(?:\n[ \t]*(?:[-*+\u2022]|\d+[.)])[^\n]*)+/gm, ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|shall\\s+not)\\s+[^.;\\n]*?(?=(?<!,)\\s+(?:and|va)\\s+(?:${NON_ORDER_VERBS})\\b|\\s+(?:but|nhung|then|however)\\b|[.;\\n]|$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:khong|chua)\\s+[^.;\\n]*?(?=\\s+(?:nhung|tuy nhien)\\b|[.;\\n]|$)`, 'g'), ' ')
    .replace(/"[^"\n]*\s[^"\n]*"|`[^`\n]*\s[^`\n]*`|\u201c[^\u201d\n]*\u201d/g, ' ')
    .replace(/\b(?:uu tien|prefer(?:red)?)\s+(?:a\s+|an\s+)?(?:configuration|config|cau hinh)\s+(?:change|changes|update|thay doi)\b/g, ' ')
    .replace(/\b(?:neu\s+(?:chi\s+)?(?:phai|can|thieu|khong du|bang chung chua du)(?![^.;\n]*\b(?:restart|deploy|xoa|delete|remove|cancel)\b)|if\s+(?:needed|necessary|required|evidence is insufficient))\b[^.;\n]*/g, ' ')
    .replace(/[^.;\n]*\b(?:nao|gi|sao|the nao|bao nhieu)\b[^.;\n]*\?/g, ' ')
    .replace(/\bchinh\s+(?:xac|sach)\b|\b(?:phuong an|cach|de xuat|ban)\s+(?:sua|fix)\b|\b(?:diem|cho|muc|phan)\s+(?:phai|can|nen)\s+(?:sua|fix)\b/g, ' ')
    .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
    .replace(/\bwrite\s+permission\b/g, 'permission')
    .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
    .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
    // An output/deliverable spec ("Output: fix direction", "each: title, fix direction", "Output:
    // fixes / fix list / acceptance to close") NAMES the artifacts the answer must contain; inside
    // such a clause "fix" is a deliverable noun, not a mutation order, so a read-only audit with a
    // fix-shaped deliverable list must not owe write evidence (FS-01). A determiner object inside
    // the span ("Output: fix the bug in parser.ts") stays a real order - fail closed.
    // Round-2 (FS-01 B1-B4): a span runs through a file-extension dot ("fix items.ts"), a bare singular
    // "fix" is an order (never a noun), and a span keeps its order unless EVERY fix token in it is a
    // deliverable noun and no order verb / "then" remains in the clause ("fix list, commit and push").
    .replace(/(?:^|[\n.;])[ \t]*(?:[-*+•]|\d+[.)])?[ \t]*(?:outputs?|reports?|deliverables?|each|lists?|includes?|fields?|format|sections?|columns?)(?:\s+\w+){0,3}?\s*:(?:[^\n.;]|\.(?=\w))*/g,
      (span) => {
        const fixNouns = /\bfix(?:es)?(?:\s+applied\b|\s+(?:directions?|lists?|plans?|suggestions?|proposals?|items?|entries?|notes?|findings?|acceptance|recommendations?)\b)(?=\s*(?:,|$))|\bfixes\b(?=\s*(?:,|$))/g;
        const residual = span.replace(fixNouns, ' ');
        if (residual === span) return span;
        if (new RegExp(`\\b(?:then|${NON_ORDER_VERBS}|${ORDER_VERBS})\\b`).test(residual)) return span;
        return residual;
      });
}

// Explicit scope declaration (intent ownership): when the request itself declares it is read-only
// ("READ-ONLY audit", "chi doc", "make no source changes") and carries no explicit order to change
// anything, verbs and operation names inside it are descriptions (a "git stash" that already ran, "a
// worklog edit", "confirmed fixes"), not orders - so they must not demand write or operation proof.
// An explicit order (imperative-initial or modal request) keeps the request MIXED/IMPLEMENTATION:
// the declaration never overrides a real instruction, and fenced/quoted/blockquoted text is never one.
// A bare verb with no object is the tail of a negated list ("no commit, release, publish"), not an order.
const READ_ONLY_DECLARATION = /\bread[\s-]*only(?:\s+\w+){0,3}?\s+(?:audit|investigation|review|analysis|inspection|inventory|task|request|session|pass|check|diagnos\w+|verification|forensics?|reports?)\b|(?:^|\n)[\s*#>_-]*read[\s-]*only\s*[.:!—-]|\b(?:audit|investigation|review|analysis|inventory)[\s-]*only\b|[(,]\s*read[\s-]*only\s*[).]|\bchi\s+(?:doc|audit|kiem tra|kiem ke|phan tich|dieu tra)\b|\bkhong\s+sua\b|\b(?:make|with)\s+no\s+(?:source\s+|code\s+|file\s+)?(?:changes|edits|modifications)\b|\b(?:do\s+not|don't|dont|never)\s+(?:\w+\s+){0,2}edits?\b/;
const ORDER_VERBS = 'implement|fix|apply|refactor|modify|edit|write|update|add|create|build|install|deploy|redeploy|restart|push|commit|rename|remove|delete|replace|change|sua|viet|chinh|them|tao|xoa|enable|disable|set|toggle|configure|migrate|upgrade|publish|release|trien khai|khoi dong lai|(?:run|execute)\\s+(?:git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)|(?:npm|yarn)\\s+publish)|git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)';
const IMPERATIVE_ORDER = new RegExp(`^(?:[-*+\\u2022>\\d.)\\s]*)(?:(?:please|hay|vui long|now|also|first|then)\\s+)*(?:${ORDER_VERBS})\\b\\s+\\S`);
const MODAL_ORDER = new RegExp(`\\b(?:please|hay|vui long|need to|needs to|must|should|want(?:\\s+you)? to|toi muon|can phai|yeu cau)\\s+(?:[\\w-]+\\s+){0,2}(?:${ORDER_VERBS})\\b`);
function hasExplicitOrder(clauses) {
  return clauses.some((clause) => IMPERATIVE_ORDER.test(clause) || MODAL_ORDER.test(clause));
}
// Round-2b (FS-01 B5): a clause AFTER the output span still orders a change ("Output: fix lists\ncommit
// the changes", "Output: fix lists; commit"). Order detection must be request-wide, not span-local: any
// non-negated clause whose command position is an ORDER verb - with or without an object, so a bare
// trailing "commit" counts - is an explicit order. The vocabulary is the order class the read-only
// declaration must never absorb (git/publish/release/apply/run-implementation); noun-ish scaffolding
// ("tao timeline ...", "create a list") is NOT an order and must not defeat a read-only audit.
// Negated lists ("no commit, release, publish", "Khong npm publish, git push, release") are blanked
// first by neutralizeNonOrders, so their bare tails never read as orders.
const CLAUSE_ORDER_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:commit|push(?!\s+back\b)|publish|release(?!\s+(?:notes?|process|works?|plan|candidate|checklist)\b)|apply|(?:run|execute)\s+(?:the\s+)?(?:implementation|build|migration|deploy(?:ment)?|publish|release|script|command))\b/;
function ordersChangeAcrossClauses(clauses) {
  return clauses.some((clause) => CLAUSE_ORDER_LEAD.test(clause));
}
function declaredReadOnly(promptText, releasePolicy) {
  if (releasePolicy) return false;
  const plain = String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  if (!READ_ONLY_DECLARATION.test(plain)) return false;
  const text = neutralizeNonOrders(plain);
  const clauses = text.split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0])
    .filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause));
  return /\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|investigation|inventory|forensic|root cause|kiem tra|kiem ke|phan tich|dieu tra|doc log|tim hieu)\b/.test(text)
    && !hasExplicitOrder(clauses)
    && !ordersChangeAcrossClauses(clauses);
}

// Verification-only request. Root cause of a false `write-evidence` block on a "verify / re-run /
// confirm" prompt: the vocabulary scans counted nouns and compounds ("coordinator fix", "re-run",
// "template/install", "source change") as mutation orders. Order is structural: a request whose
// command-position verbs are verification verbs, with no explicit order (hasExplicitOrder) and no
// change-leading clause, orders no change - it owes verification evidence, not a write.
const VERIFY_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:(?:keep|continue|tiep tuc)\s+)?(?:verify|re-?run|confirm|xac nhan|validate|double-?check|wait(?:ing)?|monitor|watch|cho(?=\s+(?:dung\s+)?(?:job|verifier|build|test|suite|gate|ci|run|task|ket qua|xong|output)\b))\b/;
const CHANGE_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:make|rebuild|redo|rewrite|restore|revert|correct|clean|patch|resolve|ensure|run(?!(?=[^.]*\b(?:tests?|suite|gate|checks?|lint|typecheck|pilot|smoke|e2e|verif\w*|vitest|jest|audit)\b)))\b/;
export function isVerificationOnlyRequest(promptText) {
  const plain = String(promptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  const clauses = neutralizeNonOrders(plain).split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b|\broi\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0]);
  return clauses.some((clause) => VERIFY_LEAD.test(clause)) && !hasExplicitOrder(clauses)
    && !clauses.some((clause) => CHANGE_LEAD.test(clause));
}

// "Deploy and restart are banned", "Forbidden: deploy", "deploy: banned" name operations to prohibit them. The clause split on
// "and"/commas would separate the ban from the first operation, so a banned operation list is removed before splitting.
function neutralizeBannedLists(text) {
  const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin)';
  const LIST = `${OP}(?:\\s*(?:,|/|\\band\\b|\\bor\\b|\\bva\\b|\\bhoac\\b|\\balso\\b)\\s*${OP})*`;
  const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
  const LIFT = /\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/;
  const span = new RegExp(`\\b(?:(?:forbidden|prohibited|banned)\\s*:\\s*${LIST}|${LIST}\\s*:?\\s*(?:(?:is|are|remains?|van|con)\\s+)?(?:both\\s+)?${BAN})\\b`, 'g');
  return text.replace(span, (m, offset, whole) => {
    const start = Math.max(whole.lastIndexOf('.', offset), whole.lastIndexOf(';', offset), whole.lastIndexOf('\n', offset)) + 1;
    const stops = [whole.indexOf('.', offset + m.length), whole.indexOf(';', offset + m.length), whole.indexOf('\n', offset + m.length)].filter((i) => i >= 0);
    const end = stops.length ? Math.min(...stops) : whole.length;
    return LIFT.test(whole.slice(start, end)) ? m : ' ';
  });
}

export function classifyTaskSemantics({ promptText = '', targetFile = '' } = {}) {
  // A named preflight and both explicit branches are required; a failed arbitrary test is not a release policy.
  const releaseText = String(promptText).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const preflight = releaseText.match(/\b(?:yarn\s+release:verify|npm\s+run\s+release:verify)\b/)?.[0];
  const releasePolicy = preflight && /\b(?:if|neu|only when|only if)\b[^\n.;]*(?:pass|go)\b[^\n.;]*(?:release|publish)\b/.test(releaseText)
    && /\b(?:fail|no-go)\b[^\n.;]*(?:do not publish|don't publish|no publish|khong publish|khong npm publish)\b/.test(releaseText)
    ? { kind: 'conditional-release', preflight } : null;
  const text = neutralizeBannedLists(neutralizeNonOrders(String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()));
  const clauses = text.split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/);
  // Folded đúng (correctly) is also "dung"; only command-position đừng negates an order.
  const actionable = clauses.map((clause) => clause.split(/\bwithout\b/)[0]).filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause)
    && !/^[\s*+•>\d.)-]*(?:audit|inspect|review|analyze|analyse|explain|read|kiem tra|phan tich)\b/.test(clause));
  if (declaredReadOnly(promptText, releasePolicy)) return { taskKind: 'READ_ONLY' };
  const sourceOrder = actionable.some((clause) => /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause)
    && /\b(?:source|code|logic|scheduler|implementation|ma nguon)\b|\.[cm]?[jt]sx?\b/.test(clause));
  const codeChangeVerb = actionable.some((clause) => /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause));
  const reportArtifact = String(promptText).match(/(?:^|\s)((?:docs\/|reports\/)[A-Za-z0-9_./-]+\.(?:md|txt))(?=\s|[.,;:]|$)/)?.[1];
  const documentation = !sourceOrder && !/\b(?:implement|fix|refactor|modify|edit|update|sua|chinh)\b/.test(actionable.join(' ')) && reportArtifact && actionable.some((clause) => /\b(?:write|create|save|viet|tao|luu)\b/.test(clause))
    && /\b(?:report|bao cao|analysis|phan tich|document)\b/.test(text);
  const hasOperationId = /\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/.test(text);
  // A cron/job MENTION is not an operation: with a code-change verb in the request, an
  // operation needs a concrete target id; otherwise it is a coding task about scheduling.
  const cronOperation = actionable.some((clause) => /\b(?:delete|remove|cancel|xoa|huy|ensure|dam bao)\b/.test(clause)
    && /\bcron\b|scheduled\s+(?:cron\s+)?(?:task|job)|tac vu\s+(?:cron|dinh ky)/.test(clause))
    && (!codeChangeVerb || hasOperationId);
  // Non-source operations (git history/push, service restart/deploy): ordered only by an
  // actionable clause (negated/deferred/audit clauses are already filtered out). Git and
  // runtime are separate domains with separate proof; a prompt naming both stays a coding
  // task rather than being half-verified. A code-change verb anywhere keeps write evidence.
  // A clause that STATES an operation is prohibited ("production deploy vẫn bị cấm", "forbidden deploy") or merely lists a
  // production operation as a bare noun item ("* Production restart.") names it; it does not order it.
  const operationNotOrdered = (clause) => {
    const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin)';
    const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
    // A lift or past marker ("was prohibited, owner now allows", "even though it is not allowed", "khong bi chan")
    // means the prohibition is history or lifted: the clause still orders the operation.
    if (/\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/.test(clause)) return false;
    if (/^[\s*+•>\d.)-]*(?:production|prod|staging)\s+(?:restart|redeploy|deploy(?:ment)?)\s*$/.test(clause)) return true;
    // Evaluated per operation occurrence: the clause orders nothing only when EVERY operation in it is prohibited.
    // The ban must attach to its own operation: no parenthesis, dash, colon, conjunction, relative pronoun or second operation in between.
    const gap = `(?:(?!\\b(?:which|that|who|where|when|if|and|but|then)\\b|${OP})[^.;,()\\-:]){0,40}?`;
    const banAfter = new RegExp(`^${gap}\\b(?:(?:is|are|remains?|van|con)\\s+)?${BAN}\\b(?!\\s+(?:to|from)\\b)`);
    // "deploy/restart is forbidden", "deploy and restart are banned": operations joined as a list share one ban.
    const joined = new RegExp(`^\\s*(?:/|,|and|or|va|hoac)\\s*${OP}\\b`);
    const bannedAfter = (rest) => {
      if (banAfter.test(rest)) return true;
      const j = joined.exec(rest);
      return j ? bannedAfter(rest.slice(j[0].length)) : false;
    };
    const banBefore = /\b(?:forbidden|prohibited|banned)\s+(?:(?:production|prod)\s+)?$/;
    let total = 0;
    let banned = 0;
    for (const match of clause.matchAll(new RegExp(`\\b${OP}\\b`, 'g'))) {
      total += 1;
      if (bannedAfter(clause.slice(match.index + match[0].length)) || banBefore.test(clause.slice(0, match.index))) banned += 1;
    }
    return total > 0 && banned === total;
  };
  const gitOperation = actionable.some((clause) => !operationNotOrdered(clause) && /\bgit\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b|\bpush\s+(?:to\s+)?origin\b/.test(clause));
  // 'trien khai' is Vietnamese for both "deploy" and "implement": it orders a runtime operation only
  // when it names a runtime target; bare it describes work ("Tier 3 truc tiep trien khai thay Tier 2").
  // "restart"/"deploy" after a noun modifier ("process restart", "after redeploy") is a scenario, not an order.
  const runtimeOperation = actionable.some((clause) => !operationNotOrdered(clause) && /(?<!\b(?:process|crash|hard|soft|graceful|after|upon|during|across|following)\s)\b(?:restart|redeploy|deploy|khoi dong lai|trien khai\s+(?:len\s+)?(?:service|server|production|prod|staging|dich vu|may chu|moi truong))\b/.test(clause)
    && !/\.[cm]?[jt]sx?\b/.test(clause) && !/\bgit\b/.test(clause));
  const nativeDomain = cronOperation ? 'scheduled-job' : gitOperation !== runtimeOperation ? (gitOperation ? 'git-integrity' : 'service-runtime') : null;
  const operation = Boolean(nativeDomain);
  // A verification-only request orders no change; a concrete operation order (cancel/restart/push) stays operational.
  if (!releasePolicy && !operation && isVerificationOnlyRequest(promptText)) return { taskKind: 'READ_ONLY', verificationOnly: true };
  // A config MENTION is not a config change: the same clause needs a mutation verb, and a
  // request that also changes source/code is a coding task (config is part of its tests/fixtures).
  // A DIAGNOSTIC report of past changes ("which parameters/configuration has changed, if any" /
  // "tham so/cau hinh nao da thay doi, neu co") is a question about history, never an authorization
  // to mutate: only a forward order ("change X to Y") stays a config mutation.
  const CONFIG_CHANGE_REPORT_CLAUSE = /\b(?:da|has|have|had|already)\s+(?:doi|thay doi|changed?|updated?)\b|\b(?:nao|gi|which|what|report|bao cao)\b[^.;]*?\b(?:doi|thay doi|changed?|updated?)\b/;
  // A relative past-change clause inside a FORWARD imperative ("Set the config that
  // has changed to dark mode") names WHICH config — it does not make the sentence a
  // report. The override holds only when the clause's FIRST mutation word precedes
  // the config noun AND no reporting/question frame opens the clause or precedes
  // that word: in "Report what change was made to the config" the mutation word is
  // a question's noun, never an order.
  const CONFIG_MUTATION_VERB = /\b(?:set|change|toggle|enable|disable|switch|turn|configure|modify|update|edit|doi(?!\s+chieu\b)|bat(?!\s+dau\b)|tat(?!\s+ca\b)|chinh)\b/;
  const CONFIG_NOUN = /\b(?:configuration|config|toggle|cau hinh)\b/;
  const CONFIG_REPORT_FRAME = /^\s*(?:report|show|tell|list|describe|explain|summari[sz]e|bao cao|cho biet|liet ke|mo ta)\b/;
  const CONFIG_QUESTION_FRAME_PREFIX = /\b(?:what|which|how|report|bao cao|nao|gi)\b/;
  const config = !sourceOrder && actionable.some((clause) => {
    if (!CONFIG_NOUN.test(clause) || !CONFIG_MUTATION_VERB.test(clause)) return false;
    if (CONFIG_REPORT_FRAME.test(clause)) return false;
    const verb = CONFIG_MUTATION_VERB.exec(clause);
    if (CONFIG_QUESTION_FRAME_PREFIX.test(clause.slice(0, verb.index))) return false;
    const noun = CONFIG_NOUN.exec(clause);
    return !CONFIG_CHANGE_REPORT_CLAUSE.test(clause) || Boolean(noun && noun.index > verb.index);
  });
  const repository = Boolean(targetFile) || /[\w.-]+\.(?:json|ya?ml|toml|ini)\b/.test(text);
  // A status/result lookup ("check the suite output and report") orders no change: it needs a
  // lookup verb AND no mutation vocabulary anywhere in the request (fail-closed otherwise).
  const mutationWord = /\b(?:implement|fix|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/.test(text);
  // A bounded, recognizable reporting QUESTION about what changed ("Tham số/cấu hình
  // nào đã thay đổi, nếu có." / "which configuration has changed, if any") is a
  // status report even without a lookup verb — but ONLY when no actionable clause
  // actually orders a mutation: a mixed request ("Add a dark-mode button; report
  // which configuration changed") keeps its implementation contract and evidence.
  // The two lookbehinds keep a question's noun ("what change was made") and the
  // Vietnamese past-tense verb "thay đổi" from counting as mutation orders.
  const ACTIONABLE_MUTATION_ORDER = /(?<!\b(?:what|which|how|nao|gi)\s)(?<!thay )\b(?:implement|fix(?:es)?|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/;
  const configReportQuestion = !actionable.some((clause) => ACTIONABLE_MUTATION_ORDER.test(clause))
    && actionable.some((clause) => /\b(?:configuration|config|toggle|cau hinh|tham so)\b/.test(clause)
      && CONFIG_CHANGE_REPORT_CLAUSE.test(clause));
  const statusReport = (configReportQuestion || (!mutationWord
      && /\b(?:check|status|report|show|summari[sz]e|result|results|kiem tra|bao cao|trang thai|ket qua|da len chua)\b/.test(text)))
    && !operation && !config;
  // Round-2b (FS-01 B5): order detection is request-wide. A later clause that commands an order verb
  // ("Output: fix lists\ncommit the changes", "...; publish") keeps the mutation even when the output
  // span itself was neutralised to deliverable nouns; a true noun-only audit output stays read-only.
  const readOnly = (/\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|debug|forensic|root cause|kiem tra|phan tich|dieu tra|doc log|tim hieu)\b/.test(text.replace(/\bread[\s-]*only\b/g, ' ')) || statusReport)
    && !sourceOrder && !codeChangeVerb && !operation && !config && !ordersChangeAcrossClauses(actionable);
  const taskKind = operation ? (sourceOrder || codeChangeVerb ? 'MIXED' : 'OPERATIONAL')
    : config ? 'CONFIGURATION' : documentation ? 'DOCUMENTATION_OUTPUT' : readOnly ? 'READ_ONLY' : 'CODE_IMPLEMENTATION';
  const id = text.match(/\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/)?.[0] || null;
  return { taskKind, ...(releasePolicy ? { releasePolicy } : {}), ...(documentation ? { reportArtifact } : {}), ...(taskKind === 'READ_ONLY' && statusReport ? { statusReport: true } : {}), ...(config ? { configurationScope: repository ? 'repository' : 'external' } : {}),
    ...(operation && nativeDomain !== 'scheduled-job' ? { operationGoal: nativeOperationGoal(nativeDomain, actionable, text) } : {}),
    ...(operation && nativeDomain === 'scheduled-job' ? { operationGoal: { domain: 'scheduled-job', target: id, desiredState: /\b(?:delete|remove|cancel|xoa|huy|absent|removed|deleted|no longer|khong con)\b/.test(actionable.join(' ')) ? 'absent' : 'present',
      completionSemantics: /\b(?:ensure|dam bao)\b/.test(text)
        || actionable.some((clause) => /\b(?:delete|remove|cancel|xoa|huy)\b/.test(clause)
          && /\b(?:if\s+(?:it\s+)?(?:still\s+)?exists|if\s+present|neu\s+(?:van\s+|con\s+)?ton tai)\b/.test(clause))
        ? 'ensure-state' : 'execute-and-verify' } } : {}) };
}

export function applyTaskSemantics(contract, semantic) {
  const evidence = contract?.completionEvidence || [];
  const operationOnly = semantic.taskKind === 'OPERATIONAL'
    || (semantic.taskKind === 'CONFIGURATION' && semantic.configurationScope === 'external');
  return { ...(contract || {}), ...semantic,
    completionEvidence: semantic.taskKind === 'DOCUMENTATION_OUTPUT' ? ['report-artifact'] : operationOnly ? ['operation-verification']
      : semantic.taskKind === 'MIXED' ? [...new Set([...evidence, 'write-evidence', 'operation-verification'])]
        : semantic.taskKind === 'READ_ONLY' && semantic.statusReport ? []
        : semantic.taskKind === 'READ_ONLY' ? (semantic.verificationOnly || (evidence.length === 1 && evidence[0] === 'verification-evidence') ? ['verification-evidence'] : ['impact-evidence']) : evidence };
}
