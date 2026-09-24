import fs from 'node:fs/promises';
import path from 'node:path';

import { ROUTE_CATALOG } from './routeCatalog.js';
import { buildRouteSignalText } from './languageTools.js';
import { resolveContext } from './resolveContext.js';
import { deriveVerificationPlan } from './verificationPlan.js';
import { isSharedImpactFile } from './impactCatalog.js';
import {
  CONTRACT_RISK_PROFILES,
  EXECUTION_CONTRACTS,
  EXECUTION_MODE_ORDER,
  MODEL_TIER_BY_CONTRACT,
  ROUTE_EFFORTS,
  resolveModelTier,
} from '../core/executionContracts.js';
import { resolveModelRoles, readMergedRuntimeConfig, resolveConfigStage } from '../core/runtimeConfig.js';
import { runShadowDecisions } from '../decision/shadow.js';
import { resolvePlaybook } from '../core/userPlaybooks.js';

// --- v3 route-side advisory blocks (docs/pstack/SPEC-playbook-todo.md, ------------------
// SPEC-principle-index.md, SPEC-model-roles.md). All three are additive stdout text —
// they never change mode selection. Static text is byte-stable for prompt-cache reuse.
// Mirrored literally in template_project/.claude/ukit/index/route-task.mjs (parity-locked by
// tests/consistency/executionContractSync.test.js).

// SPEC-playbook-todo §2.1: numbered step lists the model copies verbatim into its todo
// list. Header carries the "new task" re-match rule (§2.5); tail carries the narrowed
// ask-surface (§2.4). Emitted on matching lanes only (§2.2).
export const WORKFLOW_POLICIES = Object.freeze({
  'bug-fix': `You own this bug. Reproduce, root-cause, fix, verify on the same surface.
If the user says "new task", re-route — do not treat the message as the next step.
1. Reproduce it yourself on the matching surface — ask the user only with a stated
   reason the surface cannot reach the target.
2. Binary-search the cause: form candidate hypotheses, rule them out until one
   survives; confirm the surviving mechanism with runtime evidence.
3. Make the smallest fix that kills the mechanism — belt-and-suspenders that
   "might help" is a hypothesis, not a fix; it does not ship.
4. Verify on the same surface: the original repro now passes. "Inconclusive" or
   wrong-surface is not a pass. A unit test shows branch behavior, not bug absence.
5. Keep the rejected hypotheses — one line each, why ruled out.
Reply: what was broken, root cause, fix, how verified — paste failing-then-passing
repro output verbatim.
Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.`,
  'issue-implementation': `You own this task. Normalize the goal, build, verify.
If the user says "new task", re-route — do not treat the message as the next step.
1. State the done condition as a checkable predicate before writing code.
2. Find the established analog — follow it unless you name why it does not fit.
3. Name the data shape and its organizing structure before writing logic.
4. Implement the smallest change satisfying the predicate.
5. Verify against the predicate on the real artifact — not "it compiles".
6. Widen once: check the impact surface the route named, no broader.
Reply: what changed, the predicate, the evidence it now holds.
Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.`,
});

// Lane → policy (§2.2). tiny-fix/local-fix stay lean (Fast Path); review-release and
// informational carry no policy.
export const WORKFLOW_POLICY_BY_MODE = Object.freeze({
  'find-cause': 'bug-fix',
  'local-build': 'issue-implementation',
  'shared-edit': 'issue-implementation',
  'map-impact': 'issue-implementation',
});

// SPEC-principle-index §2.1: ~16-line index, one line per principle; group headers are
// the index's own compression. §2.3 citation contract is the trailing line.
export const PRINCIPLE_INDEX = `Principles (cite only leaves read this session; name the decision it changed):
Core — laziness-protocol: smallest change that solves it; bias to deletion.
      foundational-thinking: pick core types/data structures before logic.
      subtract-before-you-add: remove dead weight before building.
      minimize-reader-load: collapse one-caller wrappers; shrink mutable scope.
      attack-the-premise: 2+ fixes sharing one premise failed → question the premise.
Arch — model-the-domain: encode domain in structure, not scattered conditionals.
      boundary-discipline: guards at boundaries; pure functions inside.
      migrate-callers-then-delete: migrate every caller, delete old API same wave.
Verify — prove-it-works: verify the real artifact, not proxy/self-report/compiles.
      fix-root-causes: reproduce first; no nil-guards that silence crashes.
      sequence-verifiable-units: small units each ending verifiable.
      test-behavior-not-implementation: assert what consumers observe.
Exec — guard-the-context-window: bulk to subagents; summaries in main thread.
      never-block-on-the-human: proceed, report, course-correct after.
      encode-lessons-in-structure: rule → lint/flag/script, not more prose.
When a principle shapes a decision, cite it and the choice it changed — only if you read the leaf this session.`;

// SPEC-model-roles §2.2: lanes that may delegate get the role block; Fast Path lanes
// (tiny-fix/local-fix) never delegate so the block would be dead context there.
export const MODEL_ROLES_DELEGATING_MODES = new Set([
  'local-build',
  'find-cause',
  'shared-edit',
  'map-impact',
  'review-release',
]);

// Principle index emission (§2.1): every non-trivial route — taskType non-trivial/
// shared-simple, or any mutating lane — except the Fast Path lanes, where a one-line
// edit does not need a principle index.
export function shouldEmitPrincipleIndex({ taskType = null, executionMode = null } = {}) {
  if (executionMode === 'tiny-fix' || executionMode === 'local-fix') {
    return false;
  }
  if (taskType === 'non-trivial' || taskType === 'shared-simple') {
    return true;
  }
  return Boolean(executionMode) && executionMode !== 'informational';
}

// Formats the model-roles injection block from the resolved role map. Byte-stable for
// unchanged config (fixed role order, no timestamps).
export function formatModelRolesBlock(roles = null) {
  const resolved = roles ?? resolveModelRoles(null).roles;
  const panel = Array.isArray(resolved['review-panel'])
    ? resolved['review-panel'].join('+')
    : String(resolved['review-panel']);
  return `Model roles: code→${resolved.code}, judgment→${resolved.judgment}, review-panel→${panel},
fast-worker→${resolved['fast-worker']}, vision→${resolved.vision}. Delegate via role name; inherit-parent = same model as parent.`;
}

const MAX_ACTIVE_ROUTE_SKILLS = 2;

// Declared complexity→docs mapping (DOC-201 FR-001). Canonical declaration lives in
// manifests/documentation.yaml `context_layers`; this constant is the routing-side copy
// (the router must not read the registry at runtime — zero new deps). Keep in sync.
// `queued-task` is omitted v1: docs/TASKS.md does not exist in every repo (SPEC §14).
// `shared-simple` mirrors the non-trivial layer to match deriveContextMode's FULL lane.
const CONTEXT_LAYER_DOCS = {
  taskTypes: {
    trivial: [],
    simple: ['docs/MEMORY.md'],
    'non-trivial': ['docs/MEMORY.md', 'docs/PROJECT.md', 'docs/CODE_MAP.md'],
    'shared-simple': ['docs/MEMORY.md', 'docs/PROJECT.md', 'docs/CODE_MAP.md'],
  },
  intents: {
    'open-ended': ['docs/STATUS.md'],
    'open-ended-status': ['docs/STATUS.md'],
    handoff: ['docs/AI_HANDOFF/INDEX.md'],
  },
};
const CONTEXT_DOCS_MAX = 4;

function deriveContextDocs({ taskType = null, intentMode = null } = {}) {
  const docs = [
    ...(CONTEXT_LAYER_DOCS.taskTypes[taskType] ?? []),
    ...(CONTEXT_LAYER_DOCS.intents[intentMode] ?? []),
  ];
  return unique(docs).slice(0, CONTEXT_DOCS_MAX);
}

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

// 'informational' is a real router emission (no completion contract) even though it is
// not part of the seven-lane EXECUTION_MODE_ORDER ladder.
export const ROUTE_EXECUTION_MODES = [...EXECUTION_MODE_ORDER, 'informational'];
const ROUTE_ESCALATION_CEILING = 'review-release';
const ROUTE_GOAL_MAX_LENGTH = 240;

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
    /(^|\/)(package\.json|manifests\/|.*\.d\.ts$|(^|\/)api\/|openapi|swagger)/i.test(target)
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
  return {
    floor: codes.some((code) => ROUTE_RISK_FLOOR_RAISING_CODES.has(code)) ? 'high-risk' : 'none',
    codes,
  };
}

// Route-line segment (FR-003): on 'high-risk' only the floor-raising codes print;
// on 'none' the informational codes do. Empty list → no segment at all.
function formatRiskFloorSegment(riskFloor = null) {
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
  const hasLocalTarget = Boolean(targetFile) || contextPreview?.primaryTargets?.length === 1;
  const hasBoundedVerification = (verificationRecommendation?.commands?.length ?? 0) > 0
    || buildExecutionContract(executionMode)?.verificationPolicy === 'minimal-or-targeted';
  const eligible = FAST_PATH_MODES.has(executionMode)
    && hasLocalTarget
    && riskFloor.floor === 'none'
    && hasBoundedVerification
    && !isSharedImpactFile(targetFile);
  return {
    eligible,
    suppressed: eligible ? [...FAST_PATH_SUPPRESSED] : [],
    reasons,
  };
}

// Route-line segment (FR-004): emitted only for eligible routes — ineligible
// routes keep the routeSummary.fastPath field for telemetry but stay silent.
function formatFastPathSegment(fastPath = null) {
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
function isDeliveryOnlyRequest({ signalText = '', scores = {}, targetFile = null } = {}) {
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

// Builds the additive C01 groups for one resolved route. rigor stays null until
// M01.2 derives it; ceremonyBudget/capabilityPolicy are empty shaped objects M02/M01.2
// populate; escalation.current mirrors the selected mode.
function buildResolvedRouteFields({
  routingContext = {},
  activeSkillIds = [],
  executionMode = null,
  executionContract = null,
  completionState = null,
  riskFloor = null,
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
      triggers: [],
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


export async function deriveTaskRoute({
  rootDir = process.cwd(),
  promptText = '',
  commandText = '',
  targetFile = null,
  taskType = null,
  lastExplicitUserPromptText = '',
  commandNamespace = '.claude',
  autonomyLevel = 'balanced',
  runtimeConfig = null,
  homeDir = undefined,
  // TASK-004 (FR-008/FR-009): decision-plane runtime seam — transport/env/
  // hostCapabilities overrides for the shadow evaluator. Unused at stage off.
  decisionPlaneOptions = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  // M01.1: additive route-schema stage. Absent config / absent key / unknown value all
  // resolve to "off" — the route then stays byte-identical to the pre-M01.1 shape.
  const resolvedRuntimeConfig = runtimeConfig
    ?? await readMergedRuntimeConfig(absoluteRoot, { homeDir });
  const routeSchemaStage = resolveRouteSchemaStage(resolvedRuntimeConfig);
  const normalizedPrompt = String(promptText || '').trim();
  const normalizedCommand = String(commandText || '').trim();
  const normalizedTarget = normalizeRelativeFile(absoluteRoot, targetFile);
  const intentMode = deriveIntentMode({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
  });
  const activeSkills = await selectActiveSkills({
    rootDir: absoluteRoot,
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    intentMode,
  });
  const useIndexedContext = shouldUseIndexedContext({
    activeSkills,
    targetFile: normalizedTarget,
  });
  const selectedIds = activeSkills.map((entry) => entry.id);
  const contextIntent = deriveContextIntent({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    selectedIds,
  });
  const inferredTaskType = taskType ?? inferTaskType({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    selectedIds,
    targetFile: normalizedTarget,
  });
  const executionScores = deriveExecutionScores({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    intentMode,
    taskType: inferredTaskType,
  });
  const executionCandidates = buildExecutionModeCandidates({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    intentMode,
    executionScores,
  });
  const executionMode = deriveExecutionMode({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    intentMode,
    executionScores,
    executionCandidates,
    signalText: buildRouteSignalText(normalizedPrompt, normalizedCommand),
  });
  const preservedPrompt = normalizedPrompt || String(lastExplicitUserPromptText || '').trim();
  const degradedWarnings = [];
  let contextResult = null;
  if (useIndexedContext && (contextIntent || normalizedTarget)) {
    const indexReadError = await findUnreadableIndexArtifact(absoluteRoot);
    if (indexReadError) {
      degradedWarnings.push(`resolve-context failed: ${indexReadError.message}`);
    } else {
      try {
        contextResult = await resolveContext({
          rootDir: absoluteRoot,
          intent: contextIntent,
          targetFile: normalizedTarget,
          taskType: inferredTaskType,
        });
      } catch (error) {
        degradedWarnings.push(`resolve-context failed: ${error?.message ?? String(error)}`);
      }
    }
  }
  const enrichedContextResult = expandRouteContext(contextResult);

  const contextRecommendation = useIndexedContext && degradedWarnings.length === 0
    ? buildContextRecommendation({
        commandNamespace,
        contextIntent,
        targetFile: normalizedTarget,
        taskType: inferredTaskType,
        contextResult: enrichedContextResult,
      })
    : null;
  let verificationPlan = null;
  if (useIndexedContext && contextResult) {
    try {
      verificationPlan = await deriveVerificationPlan({
        rootDir: absoluteRoot,
        intent: contextIntent,
        targetFile: normalizedTarget,
        taskType: inferredTaskType,
        contextResult: enrichedContextResult,
        skillIds: selectedIds,
        autonomyLevel,
      });
    } catch (error) {
      degradedWarnings.push(`verify-context failed: ${error?.message ?? String(error)}`);
    }
  }

  const verificationRecommendation = verificationPlan
    ? {
        ...verificationPlan,
        helperCommand: buildHelperCommand({
          commandNamespace,
          scriptName: 'verify-context.mjs',
          intent: contextIntent,
          targetFile: normalizedTarget,
          taskType: inferredTaskType,
        }),
      }
    : null;
  const nextAction = deriveNextAction({
    activeSkills,
    contextRecommendation,
    verificationRecommendation,
  });
  const handoffBudget = intentMode === 'handoff'
    ? await checkHandoffBudget(absoluteRoot)
    : null;
  const worklogBudget = await checkWorklogBudget(absoluteRoot);
  // SPEC FR-009: the lane's workflow policy resolves through the playbook layer —
  // project playbook > user playbook > builtin. resolvePlaybook already falls back to
  // the builtin table, so a null result only means the lane has no policy at all.
  const workflowPolicyName = WORKFLOW_POLICY_BY_MODE[executionMode] ?? null;
  const resolvedWorkflowPolicy = workflowPolicyName
    ? await resolvePlaybook(workflowPolicyName, { projectRoot: absoluteRoot, homeDir })
    : null;
  const routeSummary = buildRouteSummary({
    activeSkills,
    routingContext: {
      promptText: normalizedPrompt,
      lastExplicitUserPromptText: preservedPrompt,
      commandText: normalizedCommand,
      targetFile: normalizedTarget,
      contextIntent,
      taskType: inferredTaskType,
      intentMode,
      autonomyLevel,
      executionScores,
      executionCandidates,
      executionMode,
    },
    contextRecommendation,
    verificationRecommendation,
    nextAction,
    handoffBudget,
    worklogBudget,
    routeSchemaStage,
    runtimeConfig: resolvedRuntimeConfig,
    resolvedWorkflowPolicy,
  });
  const approachSelector = routeSummary?.approachSelector ?? null;

  // TASK-004 (SPEC §5 FR-008/FR-009): decision-plane hook. Stage resolves via
  // the shared resolver — absent/malformed → 'off' → zero cost, byte-identical
  // route. shadow → redacted receipt only (deterministic policy authoritative);
  // canary/default → validated preflight bundle attached. Any failure degrades
  // to the deterministic baseline with one bounded diagnostic.
  const decisionPlaneStage = resolveConfigStage(resolvedRuntimeConfig, 'decisionPlane.stage');
  if (decisionPlaneStage !== 'off' && resolvedRuntimeConfig?.decisionPlane?.enabled !== false) {
    try {
      const shadow = await runShadowDecisions({
        route: routeSummary,
        config: resolvedRuntimeConfig,
        transport: decisionPlaneOptions?.transport,
        hostCapabilities: decisionPlaneOptions?.hostCapabilities,
        env: decisionPlaneOptions?.env,
        projectRoot: absoluteRoot,
        homeDir,
        now: decisionPlaneOptions?.now,
        deadlineMs: decisionPlaneOptions?.deadlineMs,
      });
      if (shadow?.receipt) {
        routeSummary.decisionPlane = {
          stage: decisionPlaneStage,
          receipt: shadow.receipt,
          ...(shadow.preflight ? { preflight: shadow.preflight } : {}),
        };
        if (shadow.receipt.fallbackCode) {
          degradedWarnings.push(
            `decision-plane ${decisionPlaneStage}: ${shadow.receipt.outcomeClass} (${shadow.receipt.fallbackCode})`,
          );
        }
      }
    } catch (error) {
      degradedWarnings.push(
        `decision-plane ${decisionPlaneStage}: unavailable (${error?.message ?? String(error)})`,
      );
    }
  }


  return {
    activeSkills,
    routingContext: {
      promptText: normalizedPrompt,
      lastExplicitUserPromptText: preservedPrompt,
      commandText: normalizedCommand,
      targetFile: normalizedTarget,
      contextIntent,
      taskType: inferredTaskType,
      intentMode,
      autonomyLevel,
      executionScores,
      executionCandidates,
      executionMode,
    },
    approachSelector,
    contextRecommendation,
    verificationRecommendation,
    nextAction,
    routeSummary,
    handoffBudget,
    worklogBudget,
    ...(degradedWarnings.length > 0 ? { degradedWarnings } : {}),
  };
}

export function buildRouteSummary({
  activeSkills = [],
  routingContext = {},
  contextRecommendation = null,
  verificationRecommendation = null,
  nextAction = null,
  handoffBudget = null,
  worklogBudget = null,
  contextDocs = null,
  routeSchemaStage = 'off',
  runtimeConfig = null,
  resolvedWorkflowPolicy = null,
  // TASK-004 (FR-009): additive decision-plane block for callers that already
  // hold a shadow/canary result (deriveTaskRoute attaches post-build since the
  // evaluator consumes the built summary). Absent → no field, byte-identical.
  decisionPlane = null,
} = {}) {
  const autonomyLevel = routingContext.autonomyLevel ?? 'balanced';
  const delegationRecommendation = deriveDelegationRecommendation({
    activeSkills,
    routingContext,
    contextRecommendation,
    verificationRecommendation,
    autonomyLevel,
  });
  const preview = contextRecommendation?.preview ?? {};
  const primaryTargets = summarizeCompactList(preview.primaryTargets ?? [], 2);
  const relatedTests = summarizeCompactList(preview.relatedTests ?? [], 2);
  const styleFiles = summarizeCompactList(preview.styleFiles ?? [], 1);
  const primaryCommands = unique(verificationRecommendation?.commands ?? []);
  const fallbackCommands = unique(verificationRecommendation?.fallbackCommands ?? []);
  const preferredOrder = unique(
    verificationRecommendation?.executionPolicy?.preferredOrder
      ?? [...primaryCommands, ...fallbackCommands],
  );
  const policyMode = verificationRecommendation?.executionPolicy?.policyMode ?? null;
  const editGuardHint = isSharedImpactFile(routingContext.targetFile) ? 'anchor-required' : null;
  const taskType = routingContext.taskType ?? null;
  const contextMode = deriveContextMode(taskType);
  const compactHelperLane = nextAction?.type === 'pull-indexed-context'
    && typeof contextRecommendation?.command === 'string'
    && contextRecommendation.command.trim();
  const executionMode = routingContext.executionMode ?? null;
  const executionScores = routingContext.executionScores ?? null;
  const executionCandidates = routingContext.executionCandidates ?? null;
  const approachSelector = buildApproachSelectorResult({
    executionMode,
    executionScores,
    executionCandidates,
  });
  const executionContract = buildExecutionContract(executionMode);
  const continuousExecution = buildContinuousExecutionPolicy(autonomyLevel);
  const completionState = buildCompletionState({
    executionMode,
    verificationRecommendation,
  });
  const continuationState = buildContinuationState({
    nextActionType: nextAction?.type ?? null,
    completionState,
  });
  // FR-003 (M01.2'): riskFloor is a top-level additive field emitted whenever ANY
  // of rigor/fastPath/escalation stages is on — fastPath/escalation consumers read
  // it even when routeSchema is off. All three off → absent, byte-identical route.
  const riskStageOn = ['rigor', 'fastPath', 'escalation']
    .some((key) => resolveRouteStage(runtimeConfig, key) !== 'off');
  const riskFloor = riskStageOn
    ? deriveRiskFloor({
        promptText: routingContext.promptText,
        commandText: routingContext.commandText,
        targetFile: routingContext.targetFile ?? null,
        executionMode,
        activeSkillIds: activeSkills.map((entry) => entry.id),
        contextPreview: contextRecommendation?.preview ?? null,
      })
    : null;
  const riskSegment = formatRiskFloorSegment(riskFloor);
  // FR-003 (M01.2' limits fragment): the rigor advisory — emitted whenever
  // rigor.stage is on, independent of fastPath/escalation. Stage off → no
  // segment, byte-identical route.
  const limitsSegment = resolveRouteStage(runtimeConfig, 'rigor') !== 'off'
    ? formatLimitsSegment(deriveCeremonyLimits(executionContract))
    : null;
  // FR-004 (M01.3'): fastPath is emitted whenever its own stage is on — the field
  // is always set then (eligible or not) so telemetry/harness can read it; the
  // route-line segment prints only for eligible routes.
  const fastPathStage = resolveRouteStage(runtimeConfig, 'fastPath');
  const fastPath = fastPathStage !== 'off'
    ? {
        eligible: false,
        suppressed: [],
        reasons: [],
        ...deriveFastPath({
          executionMode,
          targetFile: routingContext.targetFile ?? null,
          riskFloor,
          verificationRecommendation,
          contextPreview: contextRecommendation?.preview ?? null,
        }),
        stage: fastPathStage,
      }
    : null;
  const fastPathSegment = formatFastPathSegment(fastPath);
  const resolvedRouteFields = routeSchemaStage !== 'off'
    ? buildResolvedRouteFields({
        routingContext,
        activeSkillIds: activeSkills.map((entry) => entry.id),
        executionMode,
        executionContract,
        completionState,
        riskFloor,
      })
    : null;
  const helperHint = compactHelperHint(
    compactHelperLane
      ? contextRecommendation?.command
      : (
        nextAction?.command
          ? null
          : verificationRecommendation?.helperCommand
      ),
  );
  const nextActionCommand = compactHelperLane ? null : nextAction?.command ?? null;
  const handoffFile = routingContext.intentMode === 'handoff' ? 'docs/AI_HANDOFF/ACTIVE.md' : null;
  // DOC-201 FR-002: resolved context-layer docs (declared in manifests/documentation.yaml).
  // Explicit override wins; otherwise derive from taskType + intentMode.
  const resolvedContextDocs = ((Array.isArray(contextDocs) ? contextDocs : null)
    ?? deriveContextDocs({ taskType, intentMode: routingContext.intentMode ?? null }))
    .slice(0, CONTEXT_DOCS_MAX);
  const docsSegment = resolvedContextDocs.length > 0
    ? `docs=[${resolvedContextDocs.slice(0, CONTEXT_DOCS_MAX).map((p) => path.posix.basename(String(p).replaceAll('\\', '/'))).join(',')}]`
    : null;
  // v3 advisory blocks (SPEC-playbook-todo / SPEC-principle-index / SPEC-model-roles):
  // additive stdout text only — never change mode selection.
  const workflowPolicyName = WORKFLOW_POLICY_BY_MODE[executionMode] ?? null;
  const workflowPolicy = workflowPolicyName
    ? (resolvedWorkflowPolicy?.body ?? WORKFLOW_POLICIES[workflowPolicyName])
    : null;
  const principleIndex = shouldEmitPrincipleIndex({ taskType, executionMode })
    ? PRINCIPLE_INDEX
    : null;
  const modelRolesResolution = resolveModelRoles(runtimeConfig);
  const modelRolesBlock = MODEL_ROLES_DELEGATING_MODES.has(executionMode)
    ? formatModelRolesBlock(modelRolesResolution.roles)
    : null;
  const summaryLine = [
    routingContext.taskType ? `task=${routingContext.taskType}` : null,
    handoffFile ? `handoff=${handoffFile}` : null,
    formatCompactSegment('targets', primaryTargets),
    docsSegment,
    formatCompactSegment('tests', relatedTests),
    formatCompactSegment('styles', styleFiles),
    editGuardHint ? `editGuard=${editGuardHint}` : null,
    riskSegment,
    limitsSegment,
    fastPathSegment,
    delegationRecommendation?.hint ? `delegate=${delegationRecommendation.hint}` : null,
    policyMode ? `policy=${policyMode}` : null,
    workflowPolicyName ? `workflow=${workflowPolicyName}` : null,
    handoffBudget?.warning ? `budget=${handoffBudget.warning}` : null,
    worklogBudget?.warning ? `budget=${worklogBudget.warning}` : null,
  ].filter(Boolean).join(' | ');

  return {
    primaryCommands,
    fallbackCommands,
    preferredOrder,
    policyMode,
    editGuardHint,
    executionMode,
    executionScores,
    executionCandidates,
    approachSelector,
    executionContract,
    completionState,
    // M01.1 additive C01 groups — present only when routing.routeSchema.stage != "off".
    ...(resolvedRouteFields ?? {}),
    // FR-003 additive top-level field — present only when a risk stage is on.
    ...(riskFloor ? { riskFloor } : {}),
    // FR-004 additive top-level field — present only when fastPath stage is on.
    ...(fastPath ? { fastPath } : {}),
    continuationState,
    autonomyLevel,
    continuousExecution,
    intentMode: routingContext.intentMode ?? null,
    handoffFile,
    handoffBudget,
    worklogBudget,
    delegateHint: delegationRecommendation?.hint ?? null,
    nextActionType: nextAction?.type ?? null,
    nextActionCommand,
    helperHint,
    contextMode,
    contextDocs: resolvedContextDocs,
    workflowPolicyName,
    workflowPolicy,
    // TASK-007: emitted only when a policy is emitted — the stage-off route shape
    // stays unchanged on lanes that carry no workflow policy.
    ...(workflowPolicy ? { workflowPolicySource: resolvedWorkflowPolicy?.source ?? 'builtin' } : {}),
    principleIndex,
    modelRolesBlock,
    // TASK-004 additive field — present only when a caller supplies a
    // decision-plane result (stage != 'off').
    ...(decisionPlane ? { decisionPlane } : {}),
    line: summaryLine || 'task=unknown',
  };
}

// Execution-ledger.mjs mirrors this policy for its Stop gate; the two must stay aligned.
// MAX_CONTINUATIONS (6) below is the same constant the ledger enforces for bounded modes.
function buildContinuousExecutionPolicy(autonomyLevel) {
  if (autonomyLevel === 'vibecode') {
    return {
      enabled: true,
      stopOn: ['completion-evidence', 'genuine-blocker', 'dangerous-command-decision'],
      maxContinuations: null,
    };
  }
  return { enabled: false, maxContinuations: 6 };
}

function deriveContextMode(taskType) {
  if (taskType === 'trivial' || taskType === 'simple') return 'LITE';
  if (taskType === 'non-trivial' || taskType === 'shared-simple') return 'FULL';
  return null;
}

function deriveExecutionScores({
  promptText = '',
  commandText = '',
  targetFile = null,
  intentMode = null,
  taskType = null,
} = {}) {
  const raw = `${promptText ?? ''}\n${commandText ?? ''}`.toLowerCase();
  const sharedRisk = isSharedImpactFile(targetFile);
  const directTransformSignal = /\b(change|replace|set|rename|convert|swap)\b/.test(raw) || /\bchange\s+.+\s+to\s+.+\b/.test(raw);
  const smallFixSignal = /\b(adjust|tweak|patch|fix|modify|update|apply)\b/.test(raw);
  const buildSignal = /\b(build|create|add|implement|feature)\b/.test(raw);
  const debugSignal = intentMode === 'debug-specific' || /\b(root cause|debug|triage|flaky|investigate|why)\b/.test(raw);
  const reviewSignal = intentMode === 'review-specific' || /\b(review|audit|verify|release readiness)\b/.test(raw);
  const failureSignal = /\b(failing|failed|broken|error|crash|timeout|undefined|exception|eacces|trace)\b/.test(raw);
  const impactSignal = /\b(map impact|impact|blast radius|all affected|across (?:runtime|templates|helpers|adapters|mirrors)|affected adapters|affected mirrors|inspect impact)\b/.test(raw);
  const boundedEditSignal = /\b(one[- ]line|small|tiny|single|local|guard|log line|loading message|label)\b/.test(raw);
  const implementSignal = /\b(implement|apply|update|modify|add|create|ship|deliver|fix)\b/.test(raw)
    || /\bchange\s+.+\s+to\s+.+\b/.test(raw);
  const explicitTarget = Boolean(targetFile);

  let editCertainty = 0;
  if (directTransformSignal) {
    editCertainty = 3;
  } else if (smallFixSignal) {
    editCertainty = 2;
  } else if (buildSignal) {
    editCertainty = 1;
  }

  let investigationNeed = 0;
  if (debugSignal) {
    investigationNeed = 3;
  } else if (failureSignal) {
    investigationNeed = 2;
  }

  let blastRadius = 0;
  if (sharedRisk) {
    blastRadius = 3;
  } else if (taskType === 'non-trivial' || taskType === 'shared-simple') {
    blastRadius = 2;
  } else if (!targetFile) {
    blastRadius = 1;
  }

  let verificationBurden = 1;
  if (reviewSignal || sharedRisk) {
    verificationBurden = 3;
  } else if (debugSignal || taskType === 'non-trivial') {
    verificationBurden = 2;
  }

  let ambiguity = 0;
  if (!targetFile) {
    ambiguity = 2;
  } else if (buildSignal && !directTransformSignal && !smallFixSignal) {
    ambiguity = 1;
  }

  return {
    editCertainty,
    investigationNeed,
    blastRadius,
    verificationBurden,
    ambiguity,
    sharedRisk,
    directTransformSignal,
    smallFixSignal,
    buildSignal,
    debugSignal,
    reviewSignal,
    failureSignal,
    impactSignal,
    boundedEditSignal,
    implementSignal,
    explicitTarget,
  };
}

// A prompt that only asks a question (no command, no action verb, no error report) is
// asking for an explanation, not a repository change. Routing it to an investigation or
// edit lane fabricates write/verification debt the completion gate then enforces against an
// answer turn. Kept byte-equivalent to the shipped copies in
// template_project/.claude/ukit/index/route-task.mjs and template_project/.claude/hooks/skill-router.sh;
// this is the canonical copy those are mirror-tested against. It deliberately ignores
// targetFile: an edit order phrased as a question is caught by implementWords below, while a
// pure targeted question ("how does X work?") is still just a question.
function isInformationalPrompt({
  promptText = '',
  commandText = '',
  scores = null,
} = {}) {
  if (String(commandText || '').trim()) return false;
  const raw = String(promptText || '').toLowerCase().trim();
  if (!raw) return false;
  const questionSignal = raw.includes('?')
    || /\b(what|how|when|which|where|who|is|are|does|do|did|can|could|would|should|will)\b/.test(raw)
    || /(là\s+(?:[^\s]+\s+){0,2}gì|thế nào|như thế nào|bao nhiêu|khi nào|bao giờ|ở đâu|nghĩa là|được không|không\b)/.test(raw);
  // '?' or a leading/Vietnamese interrogative — required to overrule error wording.
  const strongQuestion = raw.includes('?')
    || /^(what|how|when|which|where|who|is|are|does|do|did|can|could|would|should|will)\b/.test(raw)
    || /(là\s+(?:[^\s]+\s+){0,2}gì|thế nào|như thế nào|bao nhiêu|khi nào|bao giờ|ở đâu)/.test(raw);
  if (scores) {
    if (
      scores.implementSignal
      || scores.reviewSignal
      || scores.debugSignal
      || scores.impactSignal
      || scores.smallFixSignal
      || scores.directTransformSignal
    ) {
      return false;
    }
    if (scores.failureSignal && !strongQuestion) {
      return false;
    }
  }
  const implementWords = /(?<![A-Za-z0-9_])(implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|sửa|thêm|tạo|xóa|đổi|thay thế|cập nhật|viết|build|chạy|cài)(?![A-Za-z0-9_])/.test(raw);
  if (implementWords) return false;
  const investigationWords = /\b(why|debug|triage|root cause|investigate|tại sao)\b/.test(raw);
  if (investigationWords) return false;
  // \b never matches around 'lỗi' (diacritics are not \w), so test it as a plain
  // substring: an error report is informational only when phrased as a question.
  if (raw.includes('lỗi') && !strongQuestion) return false;
  const reviewWords = /\b(review|audit|verify)\b/.test(raw);
  if (reviewWords) return false;
  return questionSignal;
}


// @decision-point preflight.execution-lane.v1 — the execution lane is a
// registered preflight decision; this deterministic ladder is its
// 'deterministic-route' fallback policy implementation.
function deriveExecutionMode({
  promptText = '',
  commandText = '',
  targetFile = null,
  intentMode = null,
  executionScores = {},
  executionCandidates = null,
  signalText = '',
} = {}) {
  const raw = `${promptText ?? ''}\n${commandText ?? ''}`.toLowerCase();
  const signalRaw = `${raw}\n${String(signalText || '').toLowerCase()}`;
  const scores = executionScores;
  const candidates = executionCandidates ?? buildExecutionModeCandidates({
    promptText,
    commandText,
    targetFile,
    intentMode,
    executionScores,
  });
  const explicitReviewLead = /\b(review this|audit this|review\b.*\brelease readiness|verify\b.*\brelease readiness)\b/.test(raw);
  const releaseVerificationContinuation = /\b(?:pending\s+diff[- ]review|self-install|verify\s+(?:consistency|release)|release\s+(?:verification|readiness))\b/.test(raw)
    && /\b(?:release|tag|publish|push|report)\b/.test(raw);
  const strongImpactLead = scores.sharedRisk
    && (scores.impactSignal || /\b(check all affected|map all affected|across all affected)\b/.test(raw));
  const boundedLocalBuildCandidate = scores.buildSignal && scores.boundedEditSignal && scores.explicitTarget && !scores.sharedRisk;
  // Delivery-only requests carry no completion contract (see isDeliveryOnlyRequest).
  const deliveryOnlySignal = isDeliveryOnlyRequest({ signalText: signalRaw, scores, targetFile });
  // A pure consultation question ("Rồi việc kế tiếp của tôi phải làm gì…?", "how do I
  // measure this on another machine?") asks for an answer, not a repository change. The
  // signal regexes are English-only, so a Vietnamese (or signal-free English) question
  // with no target file scores every candidate mode ≤ 0 and the ladder's upward bias
  // resolves the 0-score find-cause/shared-edit tie to shared-edit — fabricating
  // write+verification debt that a text answer can never satisfy, after which the
  // completion gate blocks the answer turn until the continuation cap releases it.
  // Consultation questions carry no completion contract instead. A question that also
  // carries an implement/review/debug/failure signal keeps its lane; targeted questions
  // (explicit file target) keep their contract so a Vietnamese edit order against a
  // named file stays enforced.
  const trimmedPromptText = String(promptText || '').trim();
  const foldedPromptText = trimmedPromptText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd');
  const leadingInterrogative = /^(?:what|how|which|when|where|who)\b/.test(foldedPromptText)
    || /^(?:lam sao|the nao|nhu the nao|nhu nao|vi sao|tai sao|khi nao|bao gio|bao nhieu|o dau|phai lam gi|lam gi|lam cach nao)\b/.test(foldedPromptText);
  const questionShapedPrompt = /\?\s*$/.test(trimmedPromptText)
    || leadingInterrogative
    || /\b(?:la gi|duoc khong)\s*$/.test(foldedPromptText);
  // Implement verbs (Vietnamese included — the English-only scores above cannot see
  // them) mark an action order even when phrased as a question ("ban sua giup toi…?" is
  // an edit order, not a consultation). A leading interrogative overrides them:
  // "Lam sao ma do duoc khi toi cai…?" asks HOW something is done, it does not order
  // the action performed.
  const consultationImplementWords = /(?<![A-Za-z0-9_])(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|sửa|thêm|tạo|xóa|đổi|thay thế|cập nhật|viết|chạy|cài)(?![A-Za-z0-9_])/.test(trimmedPromptText);
  const consultationOnlySignal = questionShapedPrompt
    && (leadingInterrogative || !consultationImplementWords)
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

  if (isInformationalPrompt({ promptText, commandText, scores })) {
    return 'informational';
  }

  if (
    releaseVerificationContinuation
    || ((intentMode === 'review-specific' || explicitReviewLead) && !scores.implementSignal)
  ) {
    return 'review-release';
  }

  if (deliveryOnlySignal || consultationOnlySignal) {
    return 'informational';
  }

  if (strongImpactLead || (scores.blastRadius >= 3 && (scores.ambiguity >= 2 || scores.investigationNeed >= 2))) {
    return 'map-impact';
  }

  if (scores.sharedRisk && scores.failureSignal && scores.investigationNeed >= 2 && !scores.impactSignal) {
    return 'shared-edit';
  }

  if (scores.blastRadius >= 3 || scores.sharedRisk) {
    return 'shared-edit';
  }

  if (scores.investigationNeed >= 3 || (scores.failureSignal && scores.investigationNeed >= 2)) {
    return 'find-cause';
  }

  if (scores.directTransformSignal && !scores.explicitTarget && scores.investigationNeed === 0 && !scores.sharedRisk) {
    return 'local-build';
  }

  if (
    scores.editCertainty >= 3
    && scores.ambiguity <= 1
    && scores.blastRadius === 0
    && scores.verificationBurden <= 1
  ) {
    return 'tiny-fix';
  }

  if (boundedLocalBuildCandidate && scores.investigationNeed === 0) {
    return 'local-fix';
  }

  if (
    /\b(build|create|add|implement|feature|summary card)\b/.test(raw)
    && scores.investigationNeed === 0
    && scores.blastRadius < 3
    && !scores.boundedEditSignal
  ) {
    return 'local-build';
  }

  if (scores.editCertainty >= 2 && scores.investigationNeed === 0 && scores.blastRadius === 0) {
    return 'local-fix';
  }

  return applySafeUpwardBias(candidates, 'local-build');
}

function buildExecutionModeCandidates({
  promptText = '',
  commandText = '',
  targetFile = null,
  intentMode = null,
  executionScores = {},
} = {}) {
  const scores = executionScores;
  const raw = `${promptText ?? ''}\n${commandText ?? ''}`.toLowerCase();
  const explicitReviewLead = (intentMode === 'review-specific' || /\b(review this|audit this|review\b.*\brelease readiness|verify\b.*\brelease readiness)\b/.test(raw))
    && !scores.implementSignal;

  const modeScores = {
    'tiny-fix': (
      (scores.editCertainty * 4)
      + (scores.directTransformSignal ? 4 : 0)
      + (scores.explicitTarget ? 1 : 0)
      - (scores.failureSignal ? 4 : 0)
      - (scores.blastRadius * 4)
      - (scores.ambiguity * 2)
    ),
    'local-fix': (
      (scores.editCertainty * 3)
      + (scores.boundedEditSignal ? 3 : 0)
      + (scores.explicitTarget ? 1 : 0)
      - (scores.failureSignal ? 2 : 0)
      - (scores.blastRadius * 4)
    ),
    'local-build': (
      (scores.buildSignal ? 6 : 0)
      + (scores.editCertainty * 1)
      + (scores.explicitTarget ? 1 : 0)
      - (scores.boundedEditSignal ? 3 : 0)
      - (scores.failureSignal ? 3 : 0)
      - (scores.blastRadius * 4)
    ),
    'find-cause': (
      (scores.investigationNeed * 4)
      + (scores.failureSignal ? 3 : 0)
      + (scores.debugSignal ? 2 : 0)
      - (scores.blastRadius >= 3 ? 1 : 0)
    ),
    'shared-edit': (
      (scores.sharedRisk ? 8 : 0)
      + (scores.editCertainty * 1)
      + (scores.buildSignal ? 1 : 0)
      - (scores.impactSignal ? 2 : 0)
    ),
    'map-impact': (
      (scores.sharedRisk ? 7 : 0)
      + (scores.impactSignal ? 5 : -5)
      + (scores.ambiguity * 2)
      + scores.investigationNeed
    ),
    'review-release': (
      (explicitReviewLead ? 10 : 0)
      + (scores.reviewSignal ? 3 : 0)
      - (scores.implementSignal ? 5 : 0)
    ),
  };

  return Object.entries(modeScores)
    .map(([mode, score]) => ({ mode, score }))
    .sort((a, b) => b.score - a.score || executionModeRank(a.mode) - executionModeRank(b.mode));
}

function applySafeUpwardBias(candidates = [], fallbackMode = 'local-build') {
  const [topCandidate, competingCandidate] = candidates;
  if (!topCandidate) {
    return fallbackMode;
  }

  if (!competingCandidate) {
    return topCandidate.mode;
  }

  const scoreGap = Number(topCandidate.score ?? 0) - Number(competingCandidate.score ?? 0);
  const rankGap = executionModeRank(competingCandidate.mode) - executionModeRank(topCandidate.mode);
  if (scoreGap <= 1 && rankGap === 1) {
    return competingCandidate.mode;
  }

  return topCandidate.mode;
}

function executionModeRank(mode = '') {
  const index = EXECUTION_MODE_ORDER.indexOf(mode);
  return index >= 0 ? index : EXECUTION_MODE_ORDER.length;
}

function buildExecutionContract(executionMode = null) {
  if (!executionMode) {
    return null;
  }

  const contract = EXECUTION_CONTRACTS[executionMode];
  return contract ? { ...contract } : null;
}

function buildApproachSelectorResult({
  executionMode = null,
  executionScores = null,
  executionCandidates = null,
} = {}) {
  if (!executionMode) {
    return null;
  }

  const executionContract = buildExecutionContract(executionMode);
  const policyByMode = CONTRACT_RISK_PROFILES;
  const selectedPolicy = policyByMode[executionMode] ?? {
    riskLevel: 'local',
    contextPolicy: 'bounded-local',
  };

  return {
    executionMode,
    executionScores: executionScores ? { ...executionScores } : null,
    riskLevel: selectedPolicy.riskLevel,
    contextPolicy: selectedPolicy.contextPolicy,
    verificationPolicy: executionContract?.verificationPolicy ?? null,
    completionRule: executionContract?.completionRule ?? null,
    competingMode: executionCandidates?.[1]?.mode ?? null,
    competingScoreGap: executionCandidates?.length >= 2
      ? Number(executionCandidates[0]?.score ?? 0) - Number(executionCandidates[1]?.score ?? 0)
      : null,
    candidateModes: (executionCandidates ?? []).slice(0, 3).map((entry) => ({
      mode: entry.mode,
      score: entry.score,
    })),
  };
}

function buildCompletionState({ executionMode = null, verificationRecommendation = null } = {}) {
  if (!executionMode) {
    return null;
  }

  const contract = buildExecutionContract(executionMode);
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

function buildContinuationState({
  nextActionType = null,
  completionState = null,
} = {}) {
  const reasons = [];
  const missingEvidence = unique(completionState?.missingEvidence ?? []);

  if (nextActionType === 'pull-indexed-context') {
    reasons.push('pending-bounded-context');
  }

  if (nextActionType === 'read-skill-instructions') {
    reasons.push('pending-skill-read');
  }

  if (missingEvidence.includes('write-evidence')) {
    reasons.push('missing-write-evidence');
  }

  if (missingEvidence.includes('verification-evidence') || missingEvidence.includes('verification-plan')) {
    reasons.push('missing-verification-evidence');
  }

  if (missingEvidence.includes('impact-evidence')) {
    reasons.push('missing-impact-evidence');
  }

  const nextMilestone = reasons.includes('pending-bounded-context')
    ? 'complete-bounded-context-then-continue'
    : (
      reasons.includes('missing-write-evidence')
        ? 'produce-write-evidence'
        : (
          reasons.includes('missing-verification-evidence')
            ? 'produce-verification-evidence'
            : (
              reasons.includes('missing-impact-evidence')
                ? 'produce-impact-evidence'
                : null
            )
        )
    );

  return {
    required: reasons.length > 0,
    reasons,
    doneLanguageBlocked: reasons.length > 0,
    stopAllowedOnlyFor: reasons.length > 0 ? ['real-blocker'] : [],
    nextMilestone,
    repeatCount: reasons.length > 0 ? 1 : 0,
    stuckRisk: null,
    rescueMode: null,
    wideningBlocked: false,
    milestonePriority: reasons.length > 0 ? 'normal' : null,
  };
}

async function selectActiveSkills({ rootDir, promptText, commandText, targetFile, intentMode = null }) {
  const routeSignals = {
    promptRawText: String(promptText || '').toLowerCase(),
    promptNormalizedText: buildRouteSignalText(promptText),
    commandRawText: String(commandText || '').toLowerCase(),
    commandNormalizedText: buildRouteSignalText(commandText),
    fileText: String(targetFile || '').toLowerCase(),
  };
  const scoredEntries = ROUTE_CATALOG
    .map((entry) => scoreSkillRouteEntry(entry, routeSignals))
    .filter((entry) => entry.score > 0)
    .filter((entry) => shouldKeepRouteEntryForIntent(entry, intentMode))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const active = [];

  for (const entry of scoredEntries) {
    if (await pathExists(path.join(rootDir, entry.path))) {
      active.push(entry);
      if (active.length >= MAX_ACTIVE_ROUTE_SKILLS) {
        break;
      }
    }
  }

  return active.map(({ order, ...rest }) => rest);
}

function shouldKeepRouteEntryForIntent(entry, intentMode) {
  if (entry.id === 'next-step' && ['scoped-advice', 'docs-specific', 'handoff'].includes(intentMode)) {
    return false;
  }

  if (entry.id === 'update-status' && ['docs-specific', 'handoff'].includes(intentMode)) {
    return false;
  }

  if (entry.id === 'docs-quality' && ['open-ended-status', 'status-update'].includes(intentMode)) {
    return false;
  }

  if (entry.id === 'code-review' && intentMode === 'implement-specific') {
    return false;
  }

  return true;
}

function scoreSkillRouteEntry(entry, routeSignals = {}) {
  let score = 0;
  const reasons = [];

  for (const signal of entry.signals) {
    const {
      directText,
      normalizedText,
    } = getSignalTexts(signal.type, routeSignals);
    signal.regex.lastIndex = 0;
    const directMatch = signal.regex.test(directText);
    signal.regex.lastIndex = 0;
    const normalizedMatch = !directMatch && Boolean(normalizedText) && signal.regex.test(normalizedText);
    if (!directMatch && !normalizedMatch) {
      continue;
    }
    score += directMatch
      ? signal.score
      : Math.max(1, signal.score - 1);
    reasons.push(signal.type);
  }

  score += deriveSkillPriorityBoost(entry.id, routeSignals);

  return {
    id: entry.id,
    path: entry.path,
    contextMode: entry.contextMode ?? 'indexed',
    reasons: [...new Set(reasons)],
    score,
    order: entry.order,
  };
}

function deriveSkillPriorityBoost(skillId, routeSignals = {}) {
  const combinedPromptSignals = [
    routeSignals.promptRawText ?? '',
    routeSignals.promptNormalizedText ?? '',
    routeSignals.commandRawText ?? '',
    routeSignals.commandNormalizedText ?? '',
  ].join('\n');
  const rawPromptSignals = [
    routeSignals.promptRawText ?? '',
    routeSignals.commandRawText ?? '',
  ].join('\n');

  if (
    skillId === 'testing-quality'
    && /\b(test|tests|spec|coverage|mock|fixture|assert|vitest|jest|playwright)\b/.test(combinedPromptSignals)
  ) {
    return 1;
  }

  if (
    skillId === 'code-review'
    && /\b(implement|build|create|add|ship|deliver|refactor|integrate|integration|scaffold|feature|update|change|modify|inject|apply)\b/.test(rawPromptSignals)
    && !/\b(review|audit|diff|pr feedback|code review|kiem tra|soat)\b/.test(rawPromptSignals)
  ) {
    return -4;
  }

  return 0;
}

function getSignalTexts(signalType, routeSignals = {}) {
  if (signalType === 'command') {
    return {
      directText: routeSignals.commandRawText ?? '',
      normalizedText: routeSignals.commandNormalizedText ?? '',
    };
  }

  if (signalType === 'file') {
    return {
      directText: routeSignals.fileText ?? '',
      normalizedText: '',
    };
  }

  return {
    directText: routeSignals.promptRawText ?? '',
    normalizedText: routeSignals.promptNormalizedText ?? '',
  };
}

function deriveIntentMode({ promptText = '', commandText = '', targetFile = null } = {}) {
  const lower = buildRouteSignalText(promptText, commandText);
  const raw = `${promptText ?? ''}\n${commandText ?? ''}`.toLowerCase();
  const taskQueueNext = hasTaskQueueNextSignal(lower, raw);
  const docsSpecific = hasDocsSpecificTaskSignal(lower, raw, targetFile, { taskQueueNext });
  const statusUpdate = hasStatusUpdateSignal(lower, raw);
  const openEndedStatus = hasOpenEndedStatusSignal(lower, raw) || taskQueueNext;
  const concreteTask = hasConcreteTaskSignal(lower, raw, targetFile, { taskQueueNext });

  if (hasHandoffSignal(lower, raw)) {
    return 'handoff';
  }

  if (docsSpecific) {
    return 'docs-specific';
  }

  if (statusUpdate) {
    return 'status-update';
  }

  if (concreteTask && openEndedStatus) {
    return 'scoped-advice';
  }

  if (openEndedStatus) {
    return 'open-ended-status';
  }

  if (concreteTask) {
    if (/\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix|timeout)\b/.test(lower)) {
      return 'debug-specific';
    }
    if (/\b(review|audit|diff|pr feedback|code review|kiem tra|soat)\b/.test(raw)) {
      return 'review-specific';
    }
    if (/\b(implement|build|create|add|ship|deliver|refactor|integrate|integration|scaffold|feature|update|change|modify|inject|apply)\b/.test(raw)) {
      return 'implement-specific';
    }
  }

  return null;
}

function hasHandoffSignal(lower, raw) {
  return /\bukit:handoff\b/.test(raw)
    || /\b(ai handoff|handoff phase|handoff mode|clear handoff|update handoff|start handoff|handoff clear)\b/.test(lower)
    || /\b(brainstorm|idea dump|ideas?).{0,80}\b(handoff|tasks?|taskify|split|breakdown)\b/.test(lower)
    || /\b(handoff|tasks?|taskify|split|breakdown).{0,80}\b(brainstorm|idea dump|ideas?)\b/.test(lower)
    || /(?<![A-Za-z0-9_])(gom|chia|tach|tách|lên|len|xóa|clear|dọn).{0,80}(?<![A-Za-z0-9_])(idea|ý tưởng|y tuong|task|công việc|cong viec|handoff)(?![A-Za-z0-9_])/.test(raw)
    || /\b(bàn giao|ban giao).{0,80}\b(ai|task|công việc|cong viec)\b/.test(raw);
}

function hasHandoffClearSignal(lower, raw) {
  return /\b(clear handoff|handoff clear|dọn handoff|xóa handoff|reset handoff|compact handoff)\b/.test(lower)
    || (/\bukit:handoff\b/.test(raw) && /\b(clear|dọn|xóa|reset|compact)\b/.test(lower));
}

function hasStatusUpdateSignal(lower, raw) {
  return /\b(update|refresh|write|sync|record|capture|summarize|summarise).{0,64}\b(status\.md|project status|current state|next candidates|session state)\b/.test(lower)
    || /\b(status\.md|project status).{0,64}\b(update|refresh|write|sync|record|capture|summarize|summarise)\b/.test(lower)
    || /\b(wrap up|handoff|end this session|ending this session|session summary|before final)\b/.test(lower)
    || /\b(cap nhat|ghi lai|tong ket|chot session|ban giao).{0,64}\b(status|trang thai|viec tiep theo)\b/.test(lower)
    || /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,64}\b(status|trạng thái|việc tiếp theo)\b/.test(raw);
}

function hasOpenEndedStatusSignal(lower, raw) {
  return /\b(what next|what is next|what's next|next step|next steps|project status|current status|where are we|continue|continue from last session|roadmap|status\.md|task queue|tasks\.md|next queued task|pick next task|work from tasks)\b/.test(lower)
    || /\b(lam gi tiep|buoc tiep theo|tiep theo lam gi|lam tiep|dang o dau|trang thai project|tinh trang project|task tiep theo|viec tiep theo trong tasks)\b/.test(lower)
    || /(?<![A-Za-z0-9_])(làm gì tiếp|bước tiếp theo|tiếp theo làm gì|làm tiếp|đang ở đâu|trạng thái project|tình trạng project|task tiếp theo|việc tiếp theo trong tasks)(?![A-Za-z0-9_])/.test(raw);
}

function hasTaskQueueNextSignal(lower, raw) {
  return /\b(task queue|tasks\.md|next queued task|pick next task|work from tasks|next task from tasks|ready for ai)\b/.test(lower)
    || /\b(task tiếp theo|việc tiếp theo trong tasks|làm task trong tasks|lấy task tiếp theo)\b/.test(raw);
}

function hasConcreteTaskSignal(lower, raw, targetFile, { taskQueueNext = false } = {}) {
  if (targetFile && !isStatusFileTarget(targetFile) && !(taskQueueNext && isTasksFileTarget(targetFile))) {
    return true;
  }

  return /\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix|implement|build|create|add|ship|deliver|refactor|integrate|integration|scaffold|feature|update|change|modify|inject|apply|review|audit|diff|pr feedback|code review|auth|login|api|endpoint|test|spec)\b/.test(lower)
    || /(?<![A-Za-z0-9_])(sửa|fix|lỗi|bug|debug|implement|cài|thêm|review|kiểm tra|soát|đăng nhập)(?![A-Za-z0-9_])/.test(raw);
}

function hasDocsSpecificTaskSignal(lower, raw, targetFile, { taskQueueNext = false } = {}) {
  if (!targetFile || !isDocsTarget(targetFile)) {
    return /\b(clean tasks|cleanup tasks|prune tasks|dedupe tasks|clear completed tasks|dọn tasks|dọn task)\b/.test(lower)
      || /\b(dọn tasks|dọn task|dọn danh sách task|xóa task đã xong)\b/.test(raw);
  }

  if (taskQueueNext && isTasksFileTarget(targetFile) && !/\b(clean|cleanup|prune|dedupe|edit|template|wording|format|structure)\b/.test(lower)) {
    return false;
  }

  const targetName = path.posix.basename(String(targetFile || '').replaceAll('\\', '/')).toLowerCase();
  const explicitStatusUpdate = hasExplicitStatusUpdateSignal(lower, raw);

  if (!isStatusFileTarget(targetFile)) {
    if (explicitStatusUpdate && !mentionsTargetDoc(lower, targetName)) {
      return false;
    }

    return mentionsTargetDoc(lower, targetName)
      || /\b(edit|write|improve|document|docs?|readme|changelog|worklog|memory|code map|template|wording|copy|grammar|format|structure|heading|section|handoff notes?)\b/.test(lower)
      || /(?<![A-Za-z0-9_])(câu chữ|chỉnh|sửa chữ|ngữ pháp|định dạng|cấu trúc|tài liệu|ghi chú bàn giao)(?![A-Za-z0-9_])/.test(raw);
  }

  return /\b(template|wording|edit|copy|grammar|format|structure|heading|section|docs?)\b/.test(lower)
    || /(?<![A-Za-z0-9_])(mẫu|câu chữ|chỉnh|sửa chữ|ngữ pháp|định dạng|cấu trúc|tài liệu)(?![A-Za-z0-9_])/.test(raw);
}

function hasExplicitStatusUpdateSignal(lower, raw) {
  return /\b(update|refresh|write|sync|record|capture|summarize|summarise).{0,64}\b(status\.md|project status|current state|next candidates|session state)\b/.test(lower)
    || /\b(status\.md|project status).{0,64}\b(update|refresh|write|sync|record|capture|summarize|summarise)\b/.test(lower)
    || /\b(cap nhat|ghi lai|tong ket|chot session|ban giao).{0,64}\b(status|trang thai|viec tiep theo)\b/.test(lower)
    || /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,64}\b(status|trạng thái|việc tiếp theo)\b/.test(raw);
}

function mentionsTargetDoc(lower, targetName) {
  if (!targetName) {
    return false;
  }

  const escaped = targetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const withoutExt = escaped.replace(/\\\.md$/i, '');
  return new RegExp(`\\b(?:${escaped}|${withoutExt})\\b`, 'i').test(lower);
}

function isStatusFileTarget(targetFile) {
  return /(?:^|\/)docs\/STATUS\.md$|(?:^|\/)STATUS\.md$/i.test(String(targetFile || ''));
}

function isTasksFileTarget(targetFile) {
  return /(?:^|\/)docs\/TASKS\.md$|(?:^|\/)TASKS\.md$/i.test(String(targetFile || ''));
}

function isDocsTarget(targetFile) {
  const normalized = String(targetFile || '').replaceAll('\\', '/');
  return /(?:^|\/)docs\/.+\.md$|(?:^|\/)(?:README|CHANGELOG|AGENTS|CLAUDE|STATUS)\.md$/i.test(normalized);
}

function shouldUseIndexedContext({ activeSkills = [], targetFile = null } = {}) {
  if (activeSkills.length === 0) {
    return Boolean(targetFile);
  }

  const primarySkill = activeSkills[0] ?? null;
  const primaryIsStandalone = primarySkill?.contextMode === 'standalone';
  if (!primaryIsStandalone) {
    return true;
  }

  if (isStandaloneNonIndexedTarget(primarySkill, targetFile)) {
    return false;
  }

  if (activeSkills.some((skill) => skill?.contextMode !== 'standalone')) {
    return true;
  }

  return isCodeIndexedTarget(targetFile);
}

function isStandaloneNonIndexedTarget(primarySkill, targetFile) {
  if (typeof targetFile !== 'string' || !targetFile.trim()) {
    return false;
  }

  const normalized = targetFile.replaceAll('\\', '/');
  if (primarySkill?.id === 'docker-packaging') {
    return /(?:^|\/)(?:Dockerfile|docker-compose(?:\.ya?ml)?|compose\.ya?ml|\.dockerignore)$/i.test(normalized);
  }

  return false;
}

function isCodeIndexedTarget(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return false;
  }

  const normalized = filePath.replaceAll('\\', '/');
  if (/\.(?:[cm]?js|jsx|tsx?|vue|py|rb|go|rs|java|kt|swift|php|cs|c|cc|cpp|cxx|h|hpp|m|mm|scala|sh|bash|zsh|sql|psql|css|scss|sass|less|html|xml|json|ya?ml|toml)$/i.test(normalized)) {
    return true;
  }

  return /(?:^|\/)(?:src|test|tests|app|lib|components|pages|screens|layouts|composables|api|routes?|controllers?|services?|db|database|migrations?|prisma|SQL)\//i.test(normalized);
}

function buildContextRecommendation({
  commandNamespace,
  contextIntent,
  targetFile,
  taskType,
  contextResult,
}) {
  if (!contextIntent && !targetFile) {
    return null;
  }

  return {
    command: buildHelperCommand({
      commandNamespace,
      scriptName: 'resolve-context.mjs',
      intent: contextIntent,
      targetFile,
      taskType,
    }),
    preview: contextResult
      ? {
          taskType: contextResult.taskType,
          primaryTargets: contextResult.primaryTargets ?? [],
          analogFiles: contextResult.analogFiles ?? [],
          sharedAbstractions: contextResult.sharedAbstractions ?? [],
          relatedTests: contextResult.relatedTests ?? [],
          styleFiles: contextResult.styleFiles ?? [],
        }
      : null,
  };
}

function expandRouteContext(contextResult) {
  if (!contextResult) {
    return contextResult;
  }

  const directTestTargets = (contextResult.primaryTargets ?? []).filter(isTestLikeFile);
  if (directTestTargets.length === 0) {
    return contextResult;
  }

  return {
    ...contextResult,
    relatedTests: unique([
      ...(contextResult.relatedTests ?? []),
      ...directTestTargets,
    ]),
  };
}

function deriveNextAction({
  activeSkills = [],
  contextRecommendation = null,
  verificationRecommendation = null,
}) {
  const policy = verificationRecommendation?.executionPolicy ?? null;
  const primaryCommands = verificationRecommendation?.commands ?? [];
  const fallbackCommands = verificationRecommendation?.fallbackCommands ?? [];

  if (policy?.requiresHumanConfirmationForBroadOrRisky) {
    return {
      type: 'ask-user-confirmation',
      reason: 'Ask before broad verification because index evidence could not localize a safe targeted lane.',
      followUpCommands: [...primaryCommands, ...fallbackCommands],
    };
  }

  if (policy?.shouldAutoRunPrimaryCommands && primaryCommands.length > 0) {
    return {
      type: 'run-primary-verification',
      command: primaryCommands[0],
      reason: 'Targeted related verification is available from indexed context.',
      followUpCommands: fallbackCommands,
    };
  }

  if (policy?.shouldAutoRunFallbacks && fallbackCommands.length > 0) {
    return {
      type: 'run-fallback-verification',
      command: fallbackCommands[0],
      reason: 'No primary verification command was auto-runnable, but routed fallbacks are allowed.',
      followUpCommands: fallbackCommands.slice(1),
    };
  }

  if (contextRecommendation?.command) {
    return {
      type: 'pull-indexed-context',
      command: contextRecommendation.command,
      reason: 'Resolve the minimal indexed file bundle before widening reads.',
    };
  }

  if (activeSkills.length > 0) {
    return {
      type: 'read-skill-instructions',
      skillPaths: activeSkills.map((item) => item.path),
      reason: 'Open the matching project-local skill before acting.',
    };
  }

  return {
    type: 'inspect-structure',
    reason: 'No strong route found; inspect repository structure and indexed files first.',
  };
}

function deriveDelegationRecommendation({
  activeSkills = [],
  routingContext = {},
  contextRecommendation = null,
  verificationRecommendation = null,
  autonomyLevel = 'balanced',
} = {}) {
  const skillIds = activeSkills.map((item) => item.id);
  const lower = `${routingContext.promptText ?? ''}\n${routingContext.commandText ?? ''}`.toLowerCase();
  const preview = contextRecommendation?.preview ?? {};
  const contextBreadth = countDelegationContextBreadth(preview);
  const hasExplicitTarget = Boolean(routingContext.targetFile);
  const localizedIndexedLane = hasExplicitTarget && contextBreadth > 0 && contextBreadth <= 3;
  const hasRelatedTests = (preview.relatedTests ?? []).length > 0;
  const when = contextRecommendation?.command ? 'after-context' : 'now';

  const smallTaskMaintenanceSignal = /\b(?:ukit|docs\/tasks\.md|tasks\.md|task queue|queued tasks?|compact(?:ion)?|summari[sz](?:e|ation)|doc(?:ument)? summary|cleanup|clean up|dọn rác|dọn dẹp|auto[- ]?triage|queue maintenance|small decision|ra quyết định)\b/.test(lower)
    && /\b(?:task|queue|compact(?:ion)?|summari[sz](?:e|ation)|doc(?:ument)?s?|cleanup|clean up|dọn rác|dọn dẹp|classif(?:y|ication)|triage|maintenance|small decision|ra quyết định)\b/.test(lower);
  if (smallTaskMaintenanceSignal) {
    return {
      hint: 'ukit-small-task-maintainer',
      when,
      reason: 'Low-risk UKit maintenance decisions should use the configured small-task model without blocking the main AI flow.',
    };
  }

  if (routingContext.taskType === 'trivial') {
    return null;
  }

  if (autonomyLevel === 'conservative') {
    if (
      skillIds.includes('executing-plans')
      || /\b(execute this plan|follow this plan|implementation plan|rollout plan|controlled batches?|review checkpoints?|batch execution|execute in batches)\b/.test(lower)
    ) {
      return {
        hint: 'subagent-driven-development',
        when,
        reason: 'Explicit plan/batch execution is separable enough for deliberate subagent passes.',
      };
    }

    return null;
  }

  if (
    skillIds.includes('executing-plans')
    || /\b(execute this plan|follow this plan|implementation plan|rollout plan|controlled batches?|review checkpoints?|batch execution|execute in batches)\b/.test(lower)
  ) {
    return {
      hint: 'subagent-driven-development',
      when,
      reason: 'Explicit plan/batch execution is separable enough for deliberate subagent passes.',
    };
  }

  const noisyDebugLane = skillIds.includes('debugging-toolkit') && (
    Boolean(String(routingContext.commandText ?? '').trim())
    || /\b(debug|error|crash|stack(?: trace)?|failing|flake|flaky|timeout|triage|root cause)\b/.test(lower)
    || verificationRecommendation?.executionPolicy?.policyMode === 'confirm-then-broad'
  );
  const debugDelegationThreshold = autonomyLevel === 'free-run' ? 3 : 4;
  if (noisyDebugLane && (!localizedIndexedLane || !hasRelatedTests || contextBreadth >= debugDelegationThreshold)) {
    return {
      hint: 'bug-debugger',
      when,
      reason: 'A noisy reproduce/trace/fix loop benefits from isolated debugging context.',
    };
  }

  const hasImplementationSkill = skillIds.some((id) => DELEGATABLE_IMPLEMENTATION_SKILL_IDS.has(id));
  const clearImplementationSignal = /\b(implement|build|create|add|ship|deliver|refactor|integrat(?:e|ion)|scaffold|feature)\b/.test(lower);
  const multiLaneSignal = /\b(multiple|several|parallel|independent|across files|across modules|batch)\b/.test(lower);
  const featureDelegationTaskType = autonomyLevel === 'free-run'
    ? (routingContext.taskType === 'non-trivial' || routingContext.taskType === 'simple')
    : routingContext.taskType === 'non-trivial';
  const featureDelegationBreadth = autonomyLevel === 'free-run' ? 3 : 4;
  if (
    hasImplementationSkill
    && clearImplementationSignal
    && featureDelegationTaskType
    && (autonomyLevel === 'free-run' || !localizedIndexedLane || !hasExplicitTarget || contextBreadth >= featureDelegationBreadth || multiLaneSignal)
  ) {
    return {
      hint: 'feature-implementer',
      when,
      reason: 'A broader implementation lane can be delegated without dragging all details through the main context.',
    };
  }

  return null;
}

function deriveContextIntent({ promptText, commandText, targetFile, selectedIds }) {
  if (promptText.trim()) {
    return promptText.trim();
  }

  if (commandText.includes('triage.mjs')) {
    return `debug ${commandText.trim()}`.trim();
  }

  if (commandText.includes('query-index.mjs')) {
    return `investigate ${commandText.trim()}`.trim();
  }

  if (/\b(test|vitest|jest|playwright|cypress)\b/i.test(commandText)) {
    return targetFile ? `fix failing test around ${targetFile}` : 'fix failing test';
  }

  if (targetFile) {
    if (/^docs\//i.test(targetFile)) {
      return `update docs for ${targetFile}`;
    }
    return `work on ${targetFile}`;
  }

  if (selectedIds.includes('docs-quality')) return 'update documentation';
  if (selectedIds.includes('debugging-toolkit')) return 'debug failing issue';
  if (selectedIds.includes('testing-quality')) return 'write targeted test';
  if (selectedIds.includes('code-review')) return 'review change for regressions';
  if (selectedIds.includes('repo-maintenance')) return 'refresh stale workspace';
  if (selectedIds.includes('discover-security')) return 'review security-sensitive change';
  return '';
}

function inferTaskType({ promptText, commandText, selectedIds, targetFile = null }) {
  const lower = buildRouteSignalText(promptText, commandText);

  if (
    selectedIds.includes('discover-security')
    || selectedIds.includes('repo-maintenance')
    || /\b(auth|security|token|permission|secret|migration|uninstall|delete all|drop table|race|flaky|timeout)\b/.test(lower)
  ) {
    return 'non-trivial';
  }

  let inferred = 'simple';
  if (/\b(typo|label|text|rename|color|spacing|toggle|comment)\b/.test(lower)) {
    inferred = 'trivial';
  }

  if ((inferred === 'simple' || inferred === 'trivial') && isSharedImpactFile(targetFile)) {
    return 'shared-simple';
  }

  return inferred;
}

function shellEscape(str) {
  if (typeof str !== 'string') return '';
  // POSIX single-quote escape: close, escaped quote, reopen. The JS literal
  // needs a double backslash — "'\''" collapses to ''' and silently drops
  // the apostrophe from the routed intent text.
  return "'" + str.replace(/'/g, "'\\''") + "'";
}

function buildHelperCommand({
  commandNamespace = '.claude',
  scriptName,
  intent = '',
  targetFile = null,
  taskType = null,
}) {
  const parts = ['node', `${commandNamespace}/ukit/index/${scriptName}`];
  if (intent) {
    parts.push(shellEscape(intent));
  }
  if (targetFile) {
    parts.push('--target', shellEscape(targetFile));
  }
  if (taskType) {
    parts.push('--type', taskType);
  }
  return parts.join(' ');
}

function isTestLikeFile(filePath) {
  return /\.(test|spec)\.[a-z0-9]+$/i.test(filePath)
    || /(^|\/)(?:__tests__|tests?|specs?)\//i.test(filePath);
}

function summarizeCompactList(values, limit = 2) {
  const normalized = unique(values);
  return {
    items: normalized.slice(0, limit),
    total: normalized.length,
  };
}

function countDelegationContextBreadth(preview = {}) {
  return unique([
    ...(preview.primaryTargets ?? []),
    ...(preview.analogFiles ?? []),
    ...(preview.sharedAbstractions ?? []),
    ...(preview.relatedTests ?? []),
  ]).length;
}

function formatCompactSegment(label, summary) {
  const items = summary?.items ?? [];
  if (items.length === 0) {
    return null;
  }

  const extraCount = Math.max((summary?.total ?? items.length) - items.length, 0);
  return `${label}=${items.join(',')}${extraCount > 0 ? `,+${extraCount}` : ''}`;
}

function compactHelperHint(command) {
  if (typeof command !== 'string' || !command.trim()) {
    return null;
  }

  const normalized = command.trim().replace(/\s+/g, ' ');
  const scriptMatch = normalized.match(/^node\s+([^\s]+)(?:\s+(.*))?$/i);
  if (!scriptMatch) {
    return normalized.length > 96 ? `${normalized.slice(0, 93)}...` : normalized;
  }

  const scriptName = scriptMatch[1].split('/').pop() ?? scriptMatch[1];
  const rest = scriptMatch[2] ?? '';
  const targetMatch = rest.match(/--target\s+("[^"]+"|'[^']+'|\S+)/);
  const typeMatch = rest.match(/--type\s+(\S+)/);
  const parts = [scriptName];

  if (targetMatch) {
    parts.push(`target=${stripShellQuotes(targetMatch[1])}`);
  }
  if (typeMatch) {
    parts.push(`type=${typeMatch[1]}`);
  }

  return parts.join(' ');
}

function stripShellQuotes(value) {
  return String(value ?? '').replace(/^['"]|['"]$/g, '');
}

function normalizeRelativeFile(rootDir, rawFilePath) {
  if (typeof rawFilePath !== 'string' || !rawFilePath.trim()) {
    return null;
  }

  const trimmed = rawFilePath.trim();
  if (path.isAbsolute(trimmed)) {
    const relative = path.relative(rootDir, trimmed);
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
      return relative.replaceAll('\\', '/');
    }
    return null;
  }

  return trimmed.replace(/^\.\/+/, '').replaceAll('\\', '/');
}

async function findUnreadableIndexArtifact(rootDir) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  let entries;
  try {
    entries = await fs.readdir(indexDir);
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (!entry.endsWith('.json')) {
      continue;
    }

    try {
      JSON.parse(await fs.readFile(path.join(indexDir, entry), 'utf8'));
    } catch (error) {
      return new Error(`${entry}: ${error?.message ?? String(error)}`);
    }
  }

  return null;
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

const HANDOFF_BUDGET_MAX_LINES = 200;
const HANDOFF_FILE_MAX_LINES = 80;
const WORKLOG_BUDGET_MAX_LINES = 600;
const WORKLOG_BUDGET_MAX_ENTRIES = 30;

export async function checkHandoffBudget(rootDir) {
  const handoffDir = path.join(rootDir, 'docs', 'AI_HANDOFF');
  const checkFiles = ['ACTIVE.md', 'INDEX.md'];
  let totalLines = 0;
  const fileDetails = [];

  for (const fileName of checkFiles) {
    const filePath = path.join(handoffDir, fileName);
    try {
      const content = await fs.readFile(filePath, 'utf8');
      const lines = content.split('\n').length;
      totalLines += lines;
      fileDetails.push({ file: fileName, lines });
    } catch {
      // File may not exist yet — not an error
    }
  }

  // Also count task files
  const tasksDir = path.join(handoffDir, 'tasks');
  try {
    const taskFiles = await fs.readdir(tasksDir);
    for (const taskFile of taskFiles) {
      if (!taskFile.endsWith('.md')) continue;
      const content = await fs.readFile(path.join(tasksDir, taskFile), 'utf8');
      const lines = content.split('\n').length;
      totalLines += lines;
      fileDetails.push({ file: `tasks/${taskFile}`, lines });
    }
  } catch {
    // tasks dir may not exist
  }

  const oversizedFiles = fileDetails.filter((f) => f.lines > HANDOFF_FILE_MAX_LINES);
  const overBudget = totalLines > HANDOFF_BUDGET_MAX_LINES;

  let warning = null;
  if (overBudget) {
    warning = 'over-budget';
  } else if (oversizedFiles.length > 0) {
    warning = 'file-oversized';
  }

  return {
    totalLines,
    maxLines: HANDOFF_BUDGET_MAX_LINES,
    fileDetails,
    oversizedFiles: oversizedFiles.map((f) => f.file),
    overBudget,
    warning,
    action: warning ? 'handoff-clear' : null,
  };
}

export async function checkWorklogBudget(rootDir) {
  const worklogPath = path.join(rootDir, 'docs', 'WORKLOG.md');
  try {
    const content = await fs.readFile(worklogPath, 'utf8');
    const lines = content.split('\n').length;
    const entryMatches = content.match(/^## \d{4}-\d{2}-\d{2}/gm) ?? [];
    const entryCount = entryMatches.length;

    const overLineBudget = lines > WORKLOG_BUDGET_MAX_LINES;
    const overEntryBudget = entryCount > WORKLOG_BUDGET_MAX_ENTRIES;
    const overBudget = overLineBudget || overEntryBudget;

    let warning = null;
    if (overLineBudget && overEntryBudget) {
      warning = 'worklog-lines-and-entries-over';
    } else if (overLineBudget) {
      warning = 'worklog-lines-over';
    } else if (overEntryBudget) {
      warning = 'worklog-entries-over';
    }

    return {
      lines,
      maxLines: WORKLOG_BUDGET_MAX_LINES,
      entryCount,
      maxEntries: WORKLOG_BUDGET_MAX_ENTRIES,
      overBudget,
      warning,
      action: warning ? 'compact-worklog' : null,
    };
  } catch {
    return {
      lines: 0,
      maxLines: WORKLOG_BUDGET_MAX_LINES,
      entryCount: 0,
      maxEntries: WORKLOG_BUDGET_MAX_ENTRIES,
      overBudget: false,
      warning: null,
      action: null,
    };
  }
}

const DELEGATABLE_IMPLEMENTATION_SKILL_IDS = new Set([
  'delivery',
  'frontend',
  'frontend-design',
  'frontend-vue',
  'backend-api',
  'postgres',
  'sql-optimization-patterns',
]);
