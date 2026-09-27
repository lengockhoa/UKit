#!/usr/bin/env node
import fs from 'node:fs/promises';
// `fsSync` aliases the SAME fs module — used ONLY by the process.on('exit')
// audit-sidecar fold below (event loop is gone; async cannot run) and by the
// module-bottom direct-CLI check. Normal-path fs stays async.
import * as fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as indexCore from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';
import { ROUTE_CATALOG } from './route-catalog.mjs';
import { detectUnicGateway } from './unic-gateway.mjs';
import { withAsyncLock } from '../runtime/async-lock.mjs';
import { appendDecisionReceipt, recordLedgerEvent } from '../runtime/execution-ledger.mjs';
import {
  RESUMABLE_RUN_SCHEMA_VERSION,
  readResumableRun,
  resumableRunSourceFingerprint,
  safeTaskId,
  writeResumableRun,
} from '../runtime/resumable-run.mjs';
import {
  POLICY_VERSION as MEMORY_POLICY_VERSION,
  eligible as memoryRecordEligible,
  resolveProjectIdentityMirror,
} from '../runtime/memory-policy.mjs';
import { resolveRecordFreshness } from '../runtime/memory-freshness.mjs';
import { resolveMemoryStage } from '../runtime/memory-flags.mjs';

const {
  resolveContext,
  buildCodeIndex,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} = indexCore;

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
// Literal mirror of the canonical block in src/index/taskRouting.js — this file cannot
// import from src/, so the copy is locked by tests/consistency/executionContractSync.test.js.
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
// 'informational' is a real router emission (no completion contract) even though it is
// not part of the seven-lane execution-mode ladder.
export const ROUTE_EXECUTION_MODES = [
  'tiny-fix',
  'local-fix',
  'local-build',
  'find-cause',
  'shared-edit',
  'map-impact',
  'review-release',
  'informational',
];
const ROUTE_ESCALATION_CEILING = 'review-release';
const ROUTE_GOAL_MAX_LENGTH = 240;

// --- v3 route-side advisory blocks (docs/pstack/SPEC-playbook-todo.md, ------------------
// SPEC-principle-index.md, SPEC-model-roles.md). Literal mirror of the canonical block in
// src/index/taskRouting.js — this file cannot import from src/, so the copy is locked by
// tests/consistency/executionContractSync.test.js. All three are additive stdout text —
// they never change mode selection. Static text is byte-stable for prompt-cache reuse.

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

// SPEC-model-roles §2.1 mirror of src/core/runtimeConfig.js — role labels name WHAT the
// model is for. Values are cost-tier names or 'inherit-parent' — never raw provider
// model IDs. Arrays = panels (one agent per entry; list length sets the panel count).
export const MODEL_ROLE_TIERS = new Set(['lite', 'code', 'smart', 'vision']);
export const MODEL_ROLE_INHERIT = 'inherit-parent';
export const DEFAULT_MODEL_ROLES = Object.freeze({
  code: 'code',
  judgment: 'smart',
  'review-panel': ['smart', 'code', 'lite'],
  'fast-worker': 'lite',
  vision: 'vision',
});

function isValidModelRoleValue(value) {
  if (typeof value === 'string') {
    return MODEL_ROLE_TIERS.has(value) || value === MODEL_ROLE_INHERIT;
  }
  if (Array.isArray(value)) {
    return value.length > 0
      && value.every((entry) => MODEL_ROLE_TIERS.has(entry) || entry === MODEL_ROLE_INHERIT);
  }
  return false;
}

// Resolves the effective role→tier map. Invalid entries warn + fall back to the
// default for that role — never block, never throw. Unknown role names are dropped
// with a warning so a stale config cannot invent roles the skills don't speak.
export function resolveModelRoles(config = null) {
  const warnings = [];
  const resolved = {
    code: DEFAULT_MODEL_ROLES.code,
    judgment: DEFAULT_MODEL_ROLES.judgment,
    'review-panel': [...DEFAULT_MODEL_ROLES['review-panel']],
    'fast-worker': DEFAULT_MODEL_ROLES['fast-worker'],
    vision: DEFAULT_MODEL_ROLES.vision,
  };
  const configured = config?.modelRoles;
  if (configured === undefined || configured === null) {
    return { roles: resolved, warnings };
  }
  if (configured === null || typeof configured !== 'object' || Array.isArray(configured)) {
    warnings.push('modelRoles must be an object; using defaults.');
    return { roles: resolved, warnings };
  }
  for (const [role, value] of Object.entries(configured)) {
    if (!(role in DEFAULT_MODEL_ROLES)) {
      warnings.push(`modelRoles.${role} is not a known role; ignored.`);
      continue;
    }
    if (!isValidModelRoleValue(value)) {
      warnings.push(`modelRoles.${role} must be a tier name, 'inherit-parent', or a non-empty array of those; using default.`);
      continue;
    }
    resolved[role] = Array.isArray(value) ? [...value] : value;
  }
  return { roles: resolved, warnings };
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

// FR-008 (M07): decision-plane stage resolvers — same absent/malformed → 'off'
// contract as routing.* stages. `decisionPlane.enabled === false` is the global
// emergency disable and reads as 'off' regardless of stage keys.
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
  const signalText = buildNormalizedRouteSignalText(promptText, commandText);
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
  const signalText = buildNormalizedRouteSignalText(routingContext.promptText, routingContext.commandText);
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
const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
  'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
]);
const INLINE_SUMMARY_MAX_SEGMENTS = 5;
const INLINE_SUMMARY_SIGNAL_PATTERNS = [
  /\b(error|fail(?:ed)?|warning|assertionerror|exception|fatal|deprecated|unmet peer|ignored build scripts)\b/i,
  /(^|\s)(src|app|lib|docs|ukit|\.claude|\.codex|tests?)\//i,
  /^\s*FAIL\b/i,
  /^\s*stderr\s*\|/i,
  /^\s*stdout\s*\|/i,
];
const INLINE_SUMMARY_TAIL_PATTERNS = [
  /\b(Test Files|Tests|Packages:|Done in|short test summary info)\b/i,
  /\b(Duration|Start at)\b/i,
];

const buildNormalizedRouteSignalText = typeof indexCore.buildRouteSignalText === 'function'
  ? indexCore.buildRouteSignalText
  : (...values) => values
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join('\n')
      .toLowerCase();

// --- Vision lane (TASK-007) ---------------------------------------------------
// Vision is a CAPABILITY lane, orthogonal to the lite/code/smart COST tier. It is emitted as
// separate `visionLane`/`visionModel`/`visionReason` fields alongside `modelTier`, never in place
// of it. `modelTier` must never take the value `vision` (see buildExecutionContract() below).
const __routeTaskDir = path.dirname(fileURLToPath(import.meta.url));
const EXTRACT_IMAGE_SCRIPT_PATH = path.join(__routeTaskDir, 'extract-image.mjs');
const VISION_DETECT_TIMEOUT_MS = 800;
const VISION_IMAGE_URL_RE = /https?:\/\/\S*\.(?:png|jpe?g|gif|webp|bmp)\b/i;
const VISION_IMAGE_PATH_RE = /\.(?:png|jpe?g|gif|webp|bmp)\b/i;

/**
 * Cheap, synchronous, anchored detection against real file extensions / image URLs only.
 * Deliberately does NOT match loose substrings like "imagine", "imagery", or "anh" — those
 * contain image-ish text but never a literal `.png`/`.jpg`/etc extension.
 */
function detectVisionReasonFromText(text = '') {
  const value = String(text || '');
  if (!value) return null;
  if (VISION_IMAGE_URL_RE.test(value)) return 'url-in-text';
  if (VISION_IMAGE_PATH_RE.test(value)) return 'path-in-text';
  return null;
}

/**
 * Best-effort probe for a pasted image in the current session transcript, via extract-image.mjs
 * --detect. Never throws, never blocks the hot path beyond a short timeout: any spawn failure,
 * non-zero exit, timeout, or malformed JSON degrades to "no image detected".
 */
function detectPastedImageViaExtractor({ rootDir = process.cwd() } = {}) {
  try {
    const result = spawnSync(process.execPath, [EXTRACT_IMAGE_SCRIPT_PATH, '--detect', '--json'], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: VISION_DETECT_TIMEOUT_MS,
    });
    if (!result || result.error || result.status !== 0 || !result.stdout) {
      return false;
    }
    const parsed = JSON.parse(result.stdout);
    return Number(parsed?.imageCount) > 0;
  } catch {
    return false;
  }
}

/**
 * Gateway-aware model pick (TASK-003 aware; TASK-008 lane-fallback). Calls detectUnicGateway()
 * directly (not the CLI) to avoid a spawn on the hot path.
 *
 * Policy (mirrors the hook side in TASK-007 / ws-g.sh):
 *   - unicMode true AND aliasAvailable true  -> unic-vision (today's behavior).
 *   - unicMode true AND aliasAvailable false -> fall through to config fallback (do NOT force a
 *     failing dispatch to a model positively reported unavailable); state the unavailability in
 *     visionAdvisory so callers skip the lane and prefer native read. Since the 2026-09-11
 *     unic-gateway contract flip, the Codex catalog can no longer produce `false` (its silence
 *     never denies the lane), so this branch only fires on POSITIVE unavailability evidence
 *     from a future source.
 *   - unicMode true AND aliasAvailable missing/undefined -> keep today's behavior
 *     (return unic-vision). The strict === false check is what preserves the "missing field
 *     doesn't change today's behavior" contract from the task spec.
 *   - unicMode false -> read orchestration.modelTiers.vision.fallbackModel from config
 *     (TASK-001).
 *   - Neither available -> omit visionModel and return an advisory; a blind model is never
 *     silently named.
 */
async function resolveVisionModel({ rootDir = process.cwd() } = {}) {
  let gateway = null;
  try {
    gateway = detectUnicGateway({ rootDir });
  } catch {
    gateway = null;
  }

  const config = await readMergedConfig(rootDir);
  const fallbackModel = config?.orchestration?.modelTiers?.vision?.fallbackModel;

  if (gateway?.unicMode && gateway.aliasAvailable === false) {
    if (typeof fallbackModel === 'string' && fallbackModel.trim()) {
      return {
        visionModel: fallbackModel.trim(),
        visionAdvisory: 'vision lane detected but the unic-vision alias was positively reported '
          + 'unavailable; falling back to orchestration.modelTiers.vision.fallbackModel.',
      };
    }
    return {
      visionModel: null,
      visionAdvisory: 'vision lane detected but the unic-vision alias was positively reported '
        + 'unavailable and orchestration.modelTiers.vision.fallbackModel is not configured; no '
        + 'model was named to avoid forcing a failing dispatch — caller should prefer native read.',
    };
  }

  if (gateway?.unicMode) {
    return { visionModel: gateway.visionModel || 'unic-vision', visionAdvisory: null };
  }

  if (typeof fallbackModel === 'string' && fallbackModel.trim()) {
    return { visionModel: fallbackModel.trim(), visionAdvisory: null };
  }

  return {
    visionModel: null,
    visionAdvisory: 'vision lane detected but no vision model is configured (UNIC gateway inactive '
      + 'and orchestration.modelTiers.vision.fallbackModel is missing); no model was named to avoid '
      + 'silently naming a blind model.',
  };
}

/**
 * Detects the vision lane and, when applicable, resolves the model to use for it. Returns null
 * when the task has no image signal at all (silent when not applicable — no visionLane line, and
 * the (costlier) extractor probe only runs when the cheap flag/text checks found nothing).
 */
async function resolveVisionLane({
  rootDir = process.cwd(),
  promptText = '',
  commandText = '',
  targetFile = '',
  visionFlag = false,
} = {}) {
  let visionReason = visionFlag ? 'explicit-flag' : null;

  if (!visionReason) {
    const haystack = [promptText, commandText, targetFile].filter(Boolean).join('\n');
    visionReason = detectVisionReasonFromText(haystack);
  }

  if (!visionReason && detectPastedImageViaExtractor({ rootDir })) {
    visionReason = 'pasted-image';
  }

  if (!visionReason) {
    return null;
  }

  const { visionModel, visionAdvisory } = await resolveVisionModel({ rootDir });
  return {
    visionLane: true,
    visionReason,
    visionModel,
    visionAdvisory,
  };
}

// --- TASK-030: budgeted, fingerprint-cached router entry (routeTask) -------------------------
// The router's prompt/tool hot path used to re-pay its heaviest unchanged-input reads on
// every call: the skill-metadata stats, config parse, index staleness enumeration (one full
// git enumeration per route) and the finalize pipeline. routeTask() is the bounded library
// entry: it fingerprints every routing-relevant input with cheap bounded metadata reads,
// returns the cached route on a hit, and on a miss recomputes under one top-level
// deadline/signal, degrading to a safe reduced route instead of failing the hook.

export const ROUTE_HOT_CACHE_FILENAME = 'route-hot-cache.json';

function resolveDefaultRouteDeadlineMs() {
  // Explicit router deadline wins; otherwise derive from the wrapper's own watchdog
  // (skill-router.sh self-exits at UKIT_HOOK_DEADLINE_MS) and leave it exit headroom.
  const explicit = Number.parseInt(process.env.UKIT_ROUTE_DEADLINE_MS ?? '', 10);
  if (Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  const hookDeadline = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS ?? '', 10);
  if (Number.isFinite(hookDeadline) && hookDeadline > 800) {
    return hookDeadline - 400;
  }
  return 2500;
}

const DEFAULT_ROUTE_DEADLINE_MS = resolveDefaultRouteDeadlineMs();

// Max I/O ops (stat/readFile/readdir) per bounded scan phase. The fingerprint scan is
// deterministic and ordered, so truncation at the cap produces a stable key on both the
// write and the lookup side. 64 comfortably covers the ~54-op scan for the shipped catalog.
const DEFAULT_ROUTE_IO_BUDGET = 64;

// Bounded slice of the memory directory scanned for fingerprint metadata.
const ROUTE_MEMORY_SCAN_ENTRY_LIMIT = 16;

function createRouteBudget({ signal = null, deadlineMs = null } = {}) {
  const startedAt = Date.now();
  const effectiveDeadlineMs = Number.isFinite(deadlineMs) && deadlineMs > 0
    ? deadlineMs
    : DEFAULT_ROUTE_DEADLINE_MS;
  const deadline = startedAt + effectiveDeadlineMs;
  return {
    signal,
    deadlineMs: effectiveDeadlineMs,
    startedAt,
    deadline,
    ioReads: 0,
    expired: () => Boolean(signal?.aborted) || Date.now() >= deadline,
    expiredReason: () => (signal?.aborted ? 'signal:aborted' : 'deadline'),
    remainingMs: () => Math.max(0, deadline - Date.now()),
  };
}

/**
 * Caller-supplied cache adapters are outside the router's control and cannot be assumed to
 * settle. Keep their promises observed (so a later rejection is harmless), but never let them
 * extend the route's one top-level budget. A timeout only abandons the adapter operation; it
 * cannot cancel arbitrary adapter code, so no value from a late settlement is used.
 */
function awaitBoundedRouteCacheOperation(operation, budget, operationName) {
  if (budget.expired()) {
    return Promise.resolve({
      timedOut: true,
      reason: budget.expiredReason(),
    });
  }

  const remainingMs = budget.remainingMs();
  if (remainingMs <= 0) {
    return Promise.resolve({ timedOut: true, reason: 'deadline' });
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const timeoutResult = () => ({
      timedOut: true,
      reason: budget.expiredReason() === 'signal:aborted'
        ? 'signal:aborted'
        : `deadline:${operationName}`,
    });
    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      budget.signal?.removeEventListener?.('abort', onAbort);
    };
    const settle = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      const finalResult = result.timedOut || budget.expired()
        ? (result.timedOut ? result : timeoutResult())
        : result;
      cleanup();
      resolve(finalResult);
    };
    const onAbort = () => settle({ timedOut: true, reason: 'signal:aborted' });

    timer = setTimeout(() => settle(timeoutResult()), remainingMs);
    if (budget.signal) {
      if (budget.signal.aborted) {
        onAbort();
        return;
      }
      budget.signal.addEventListener('abort', onAbort, { once: true });
      if (budget.signal.aborted) {
        onAbort();
        return;
      }
    }

    // Promise.resolve().then() also turns a synchronous adapter throw into an observed rejection.
    Promise.resolve()
      .then(operation)
      .then(
        (value) => settle({ value }),
        (error) => settle({ error }),
      );
  });
}

async function countRouteIo(budget, promise) {
  budget.ioReads += 1;
  return promise;
}

async function statOrNothing(filePath) {
  try {
    return await fs.stat(filePath);
  } catch {
    return null;
  }
}

function statFingerprintTuple(stat) {
  return {
    exists: Boolean(stat?.isFile?.()),
    size: typeof stat?.size === 'number' ? stat.size : null,
    mtimeMs: typeof stat?.mtimeMs === 'number' ? stat.mtimeMs : null,
  };
}

function isIndexDeadlineError(error) {
  return error?.name === 'IndexDiscoveryTimeoutError';
}

/**
 * Content fingerprint over EVERY input that affects routing (TASK-030 acceptance):
 * prompt/command/target text, adapter/namespace/taskType/vision inputs, the route catalog
 * composition, per-skill file metadata (stat tuples — config/skill changes force a miss),
 * escalation config content, index generated-at, project verification metadata and the
 * bounded memory-snapshot sources. Raw prompt bodies only ever feed the hashed key — they
 * are never persisted, because the cached entry stores the opaque key plus the compact
 * route state (prompt fields stripped, see buildRouteHotCacheState).
 */
async function buildRouteHotFingerprint({ rootDir, input, budget }) {
  const absoluteRoot = path.resolve(rootDir);
  const scanReadsAtStart = budget.ioReads;
  const scanReads = () => budget.ioReads - scanReadsAtStart;
  const payload = {
    version: 1,
    promptText: String(input.promptText || '').trim(),
    lastExplicitUserPromptText: String(input.lastExplicitUserPromptText || '').trim(),
    commandText: String(input.commandText || '').trim(),
    targetFile: normalizeRelativeFile(absoluteRoot, input.targetFile),
    taskType: String(input.taskType || '').trim(),
    adapter: String(input.adapter || 'claude').trim() || 'claude',
    commandNamespace: String(input.commandNamespace || '.claude').trim() || '.claude',
    visionFlag: Boolean(input.visionFlag),
    catalog: {
      length: ROUTE_CATALOG.length,
      digest: stableMachineDigest(ROUTE_CATALOG.map((entry) => ({
        id: entry.id,
        path: entry.path,
        order: entry.order,
        contextMode: entry.contextMode ?? 'indexed',
      }))),
    },
    skills: [],
    config: null,
    indexGeneratedAtMs: null,
    project: null,
    memory: null,
  };

  for (const entry of ROUTE_CATALOG) {
    if (budget.expired()) {
      return { fingerprint: null, configJson: null, scanReads: scanReads() };
    }
    if (scanReads() >= DEFAULT_ROUTE_IO_BUDGET) {
      payload.ioBudgetExhausted = true;
      break;
    }
    const stat = await countRouteIo(budget, statOrNothing(path.join(absoluteRoot, entry.path)));
    payload.skills.push({ path: entry.path, ...statFingerprintTuple(stat) });
  }

  if (!payload.ioBudgetExhausted && !budget.expired()) {
    // Fingerprint both layers: a user-config edit must invalidate the hot cache the
    // same way a project-config edit does.
    const projectConfigStat = await countRouteIo(
      budget,
      statOrNothing(path.join(absoluteRoot, '.ukit', 'storage', 'config.json')),
    );
    const userConfigStat = await countRouteIo(
      budget,
      statOrNothing(path.join(os.homedir(), '.ukit', 'storage', 'config.json')),
    );
    payload.config = (projectConfigStat || userConfigStat)
      ? {
          project: statFingerprintTuple(projectConfigStat),
          user: statFingerprintTuple(userConfigStat),
          content: await countRouteIo(budget, readMergedConfig(absoluteRoot)),
        }
      : null;
  }

  if (!payload.ioBudgetExhausted && !budget.expired()) {
    // One bounded read of the index artifact timestamp; a rebuild (route 1) or a source
    // change that triggers one (staleness check) always changes this value.
    payload.indexGeneratedAtMs = await countRouteIo(
      budget,
      getIndexArtifactGeneratedAt({ rootDir: absoluteRoot }),
    );
  }

  if (!payload.ioBudgetExhausted && !budget.expired()) {
    const projectVerification = await readProjectVerificationFingerprint(absoluteRoot);
    budget.ioReads += projectVerification.entries.length;
    payload.project = projectVerification.fingerprint;
  }

  if (!payload.ioBudgetExhausted && !budget.expired()) {
    const memoryDirPath = path.join(absoluteRoot, '.ukit', 'storage', 'memory');
    let dirents = null;
    try {
      dirents = await countRouteIo(budget, fs.readdir(memoryDirPath, { withFileTypes: true }));
    } catch {
      dirents = null;
    }
    const memoryEntries = [];
    for (const dirent of (dirents ?? []).slice(0, ROUTE_MEMORY_SCAN_ENTRY_LIMIT)) {
      if (scanReads() >= DEFAULT_ROUTE_IO_BUDGET) {
        payload.ioBudgetExhausted = true;
        break;
      }
      const stat = await countRouteIo(budget, statOrNothing(path.join(memoryDirPath, dirent.name)));
      memoryEntries.push({ name: dirent.name, ...statFingerprintTuple(stat) });
    }
    const outputHistoryStat = await countRouteIo(
      budget,
      statOrNothing(path.join(absoluteRoot, '.ukit', 'storage', 'cache', 'output-history.json')),
    );
    payload.memory = { entries: memoryEntries, outputHistory: statFingerprintTuple(outputHistoryStat) };
  }

  if (budget.expired()) {
    return { fingerprint: null, configJson: null, scanReads: scanReads() };
  }
  return {
    fingerprint: buildCompactMachineKey('route-hot-v1', payload),
    configJson: payload.config?.content ?? null,
    scanReads: scanReads(),
  };
}

function createDefaultRouteHotCache({ rootDir }) {
  const cachePath = path.join(path.resolve(rootDir), '.claude', 'ukit', ROUTE_HOT_CACHE_FILENAME);
  return {
    cachePath,
    async read(requestKey) {
      try {
        return await readRecentCacheEntry(cachePath, requestKey, {
          maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
        });
      } catch {
        return null;
      }
    },
    async write(entry) {
      try {
        await writeRecentCacheEntry(cachePath, entry, {
          maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}

function buildRouteHotCacheState(sharedState = {}) {
  const state = { ...sharedState };
  const routingContext = { ...(state.routingContext ?? {}) };
  // Cache never stores prompt bodies or command text (TASK-030 acceptance): the opaque
  // request key already covers them, and routeTask restores lastExplicitUserPromptText
  // from the current input on a hit so printed output stays compatible with main().
  delete routingContext.promptText;
  delete routingContext.lastExplicitUserPromptText;
  delete routingContext.commandText;
  delete state.sessionId;
  state.routingContext = routingContext;
  return state;
}

function buildCachedRouteLookupState(cachedEntry, input) {
  const cachedState = cachedEntry?.state;
  if (!cachedState?.routeSummary || !Array.isArray(cachedState.activeSkills)) {
    return null;
  }
  const preservedPrompt = String(input.promptText || '').trim()
    || String(input.lastExplicitUserPromptText || '').trim();
  return {
    ...cachedState,
    routingContext: {
      ...cachedState.routingContext,
      ...(preservedPrompt ? { lastExplicitUserPromptText: preservedPrompt } : {}),
    },
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    source: 'task-route',
    ts: Date.now(),
  };
}

function buildReducedRouteState({ input, reason }) {
  // Safe reduced route: pure text-derived routing only — zero skills, no indexed context,
  // no I/O. Callers can rely on the standard state shape; routeMeta.reduced marks it.
  const absoluteRoot = path.resolve(input.rootDir ?? process.cwd());
  const normalizedPrompt = String(input.promptText || '').trim();
  const normalizedCommand = String(input.commandText || '').trim();
  const normalizedTarget = normalizeRelativeFile(absoluteRoot, input.targetFile);
  const intentMode = deriveIntentMode({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
  });
  const taskType = input.taskType ?? inferTaskType({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    selectedIds: [],
    targetFile: normalizedTarget,
  });
  const executionScores = deriveExecutionScores({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    intentMode,
    taskType,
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
    signalText: buildNormalizedRouteSignalText(normalizedPrompt, normalizedCommand),
  });
  const routingContext = {
    adapter: String(input.adapter || 'claude').trim() || 'claude',
    promptText: normalizedPrompt,
    lastExplicitUserPromptText: normalizedPrompt || String(input.lastExplicitUserPromptText || '').trim(),
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    contextIntent: deriveContextIntent({
      promptText: normalizedPrompt,
      commandText: normalizedCommand,
      targetFile: normalizedTarget,
      selectedIds: [],
    }),
    taskType,
    intentMode,
    executionScores,
    executionCandidates,
    executionMode,
    visionLane: false,
    visionReason: null,
    visionModel: null,
    visionAdvisory: null,
  };
  const route = {
    activeSkills: [],
    routingContext,
    routeSummary: buildRouteSummary({ activeSkills: [], routingContext }),
  };
  return createSharedRouteState({
    route,
    source: 'task-route',
    requestKey: null,
    sessionId: input.sessionId ?? null,
  });
}

/**
 * Bounded, fingerprint-cached router entry (TASK-030).
 * @param {object} input { rootDir, promptText, commandText, targetFile, taskType, adapter,
 *   commandNamespace, visionFlag, lastExplicitUserPromptText, sessionId }
 * @param {object} options { signal?: AbortSignal, deadlineMs?: number, cache?: adapter }
 *   adapter: { read(requestKey) -> entry|null, write(entry) -> boolean, cachePath? }
 * @returns {object} shared route state + cacheHit + bounded routeMeta diagnostics
 *   { cacheHit, reduced, reason, deadlineMs, elapsedMs, ioReads, ioBudget, cachePath }
 */
export async function routeTask(input = {}, { signal = null, deadlineMs = null, cache = null } = {}) {
  const absoluteRoot = path.resolve(input.rootDir ?? process.cwd());
  const budget = createRouteBudget({ signal, deadlineMs });
  const hotCache = cache ?? createDefaultRouteHotCache({ rootDir: absoluteRoot });
  const normalizedInput = { ...input, rootDir: absoluteRoot };
  const baseMeta = {
    cacheHit: false,
    reduced: false,
    reason: null,
    deadlineMs: budget.deadlineMs,
    elapsedMs: 0,
    ioReads: 0,
    ioBudget: DEFAULT_ROUTE_IO_BUDGET,
    cachePath: hotCache.cachePath ?? null,
  };
  const finish = (state, metaOverrides = {}) => {
    const routeMeta = {
      ...baseMeta,
      ...metaOverrides,
      elapsedMs: Date.now() - budget.startedAt,
      ioReads: budget.ioReads,
    };
    return { ...state, cacheHit: routeMeta.cacheHit, routeMeta };
  };
  const reduce = (reason) => finish(
    buildReducedRouteState({ input: normalizedInput, reason }),
    { reduced: true, reason },
  );

  // Phase 1 — fingerprint + hot-cache lookup (the only I/O on the hit path).
  if (budget.expired()) {
    return reduce(budget.expiredReason());
  }
  const scan = await buildRouteHotFingerprint({ rootDir: absoluteRoot, input: normalizedInput, budget });
  if (scan.fingerprint === null) {
    return reduce(budget.expiredReason());
  }
  const cacheRead = await awaitBoundedRouteCacheOperation(
    () => hotCache.read(scan.fingerprint),
    budget,
    'cache-read',
  );
  if (cacheRead.timedOut) {
    return reduce(cacheRead.reason);
  }
  const cachedEntry = cacheRead.error ? null : cacheRead.value;
  const cachedState = buildCachedRouteLookupState(cachedEntry, normalizedInput);
  if (cachedState) {
    return finish(cachedState, { cacheHit: true });
  }

  // Phase 2 — bounded full computation. Mirrors main()'s pipeline minus the shared-state,
  // audit and helper-cache-seeding writes (main() stays the single writer for those).
  const escalationConfig = scan.configJson
    ?? await readMergedConfig(absoluteRoot);
  const preparedRoute = await prepareTaskRoute({
    rootDir: absoluteRoot,
    promptText: normalizedInput.promptText,
    commandText: normalizedInput.commandText,
    targetFile: normalizedInput.targetFile,
    taskType: normalizedInput.taskType,
    adapter: normalizedInput.adapter,
    lastExplicitUserPromptText: normalizedInput.lastExplicitUserPromptText,
    commandNamespace: normalizedInput.commandNamespace,
    visionFlag: normalizedInput.visionFlag,
  });
  const useIndexedContext = shouldUseIndexedContext({
    activeSkills: preparedRoute.activeSkills,
    targetFile: preparedRoute.routingContext?.targetFile ?? null,
  });
  let indexGeneratedAtMs = null;
  if (useIndexedContext) {
    if (budget.expired()) {
      return reduce(budget.expiredReason());
    }
    try {
      indexGeneratedAtMs = await ensureFreshIndex({
        rootDir: absoluteRoot,
        logPrefix: 'route',
        signal: budget.signal,
        deadlineMs: budget.remainingMs(),
        discoverySnapshot: null,
      });
    } catch (error) {
      if (isIndexDeadlineError(error) || budget.expired()) {
        return reduce(budget.expiredReason() === 'signal:aborted' ? 'signal:aborted' : 'deadline:index-refresh');
      }
      throw error;
    }
  }
  const projectVerification = useIndexedContext
    ? await readProjectVerificationFingerprint(absoluteRoot)
    : null;
  if (projectVerification) {
    budget.ioReads += projectVerification.entries.length;
  }
  const recentOutputSnapshot = shouldIncludeRecentOutput({
    activeSkills: preparedRoute.activeSkills,
    routingContext: preparedRoute?.routingContext ?? {},
    useIndexedContext,
  })
    ? await buildRecentOutputSnapshot({ rootDir: absoluteRoot })
    : null;
  if (budget.expired()) {
    return reduce(budget.expiredReason());
  }
  const previousContextSnapshot = shouldIncludePreviousContext({
    routingContext: preparedRoute?.routingContext ?? {},
    useIndexedContext,
  })
    ? await buildPreviousContextSnapshot({
        rootDir: absoluteRoot,
        routingContext: preparedRoute?.routingContext ?? {},
      })
    : null;
  if (budget.expired()) {
    return reduce(budget.expiredReason());
  }
  const requestKey = buildRouteRequestKey({
    commandNamespace: normalizedInput.commandNamespace,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? null,
    activeSkills: preparedRoute.activeSkills,
    routingContext: preparedRoute.routingContext,
    previousContextSnapshot,
    recentOutputSnapshot,
  });
  const helperCacheSnapshot = await readHelperCacheSnapshot({
    rootDir: absoluteRoot,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? '',
    routingContext: preparedRoute.routingContext,
    useIndexedContext,
  });
  const route = await finalizeTaskRoute({
    rootDir: absoluteRoot,
    commandNamespace: normalizedInput.commandNamespace,
    preparedRoute,
    projectVerification,
    cachedContextResult: helperCacheSnapshot.contextResult,
    cachedVerificationPlan: helperCacheSnapshot.verificationPlan,
    useIndexedContext,
    previousContextSnapshot,
    recentOutputSnapshot,
    previousRouteSummary: null,
    escalationConfig,
    sessionId: normalizedInput.sessionId ?? null,
    indexGeneratedAtMs,
  });
  const sharedState = createSharedRouteState({
    route,
    source: 'task-route',
    requestKey,
    indexGeneratedAtMs,
    sessionId: normalizedInput.sessionId ?? null,
  });

  // Phase 3 — store under a POST-route fingerprint so the next identical call (whose own
  // scan now sees the post-route filesystem state) hits. Never cached: reduced routes.
  // A cache failure (malformed, unwritable, throwing adapter) must never fail the route.
  const postScan = await buildRouteHotFingerprint({ rootDir: absoluteRoot, input: normalizedInput, budget });
  if (postScan.fingerprint !== null && !budget.expired()) {
    const cacheWrite = await awaitBoundedRouteCacheOperation(
      () => hotCache.write({
        requestKey: postScan.fingerprint,
        updatedAt: Date.now(),
        state: buildRouteHotCacheState(sharedState),
      }),
      budget,
      'cache-write',
    );
    // Cache store failure or timeout is advisory only — the computed route is still returned.
    // `cacheWrite.error` is intentionally ignored to preserve existing error swallowing.
  }
  return finish(sharedState, { cacheHit: false });
}

export { DEFAULT_ROUTE_DEADLINE_MS, DEFAULT_ROUTE_IO_BUDGET };

async function main() {
  const args = process.argv.slice(2);
  const rootDir = getRootDir(args);
  const sharedStatePath = path.join(rootDir, '.claude', 'ukit', 'skill-router-state.json');
  const routeCachePath = path.join(rootDir, '.claude', 'ukit', 'route-cache.json');
  const routeAuditPath = path.join(rootDir, '.ukit', 'storage', 'cache', 'route-audit.json');
  const persistedPreviousState = await readJson(sharedStatePath, {});
  const sessionId = normalizeSessionId(readFlagValue(args, '--session-id'));
  const previousStateOwnershipBlocked = hasRouteStateOwner(persistedPreviousState)
    && !isRouteStateCompatible(persistedPreviousState, sessionId);
  const previousState = previousStateOwnershipBlocked ? {} : persistedPreviousState;
  const escalationConfig = await readMergedConfig(rootDir);
  const targetFile = readFlagValue(args, '--target');
  const taskType = readFlagValue(args, '--type');
  const commandText = readFlagValue(args, '--tool-command') ?? '';
  const visionFlag = args.includes('--vision');
  const lastPrompt = readFlagValue(args, '--last-prompt')
    ?? previousState?.routingContext?.lastExplicitUserPromptText
    ?? '';
  const KNOWN_ADAPTERS = new Set(['claude', 'codex', 'antigravity']);
  const rawAdapter = readFlagValue(args, '--adapter') ?? inferAdapterFromInvocation(process.argv[1] || '');
  const adapter = KNOWN_ADAPTERS.has(rawAdapter) ? rawAdapter : 'claude';
  if (rawAdapter !== adapter) {
    console.error(`route-task: unknown --adapter "${rawAdapter}" — falling back to claude`);
  }
  const commandNamespace = adapter === 'codex'
    ? '.codex'
    : (adapter === 'antigravity' ? '.antigravity' : '.claude');
  const promptText = args
    .filter((arg, index) => !isFlagOrValue(args, index))
    .join(' ')
    .trim();

  if (!promptText && !commandText && !targetFile) {
    console.error('Usage: node .codex/ukit/index/route-task.mjs "<prompt>" [--tool-command <cmd>] [--target <file>] [--type trivial|simple|non-trivial] [--session-id <id>] [--adapter codex|claude|antigravity]');
    process.exitCode = 1;
    return;
  }

  const preparedRoute = await prepareTaskRoute({
    rootDir,
    promptText,
    commandText,
    targetFile,
    taskType,
    adapter,
    lastExplicitUserPromptText: lastPrompt,
    commandNamespace,
    visionFlag,
  });
  const useIndexedContext = shouldUseIndexedContext({
    activeSkills: preparedRoute.activeSkills,
    targetFile: preparedRoute.routingContext?.targetFile ?? null,
  });
  const recentOutputSnapshot = shouldIncludeRecentOutput({
    activeSkills: preparedRoute.activeSkills,
    routingContext: preparedRoute?.routingContext ?? {},
    useIndexedContext,
  })
    ? await buildRecentOutputSnapshot({
        rootDir,
      })
    : null;
  const previousContextSnapshot = shouldIncludePreviousContext({
    routingContext: preparedRoute?.routingContext ?? {},
    useIndexedContext,
  })
    ? await buildPreviousContextSnapshot({
        rootDir,
        routingContext: preparedRoute?.routingContext ?? {},
      })
    : null;
  const indexGeneratedAtMs = useIndexedContext
    ? await ensureFreshIndex({
        rootDir,
        logPrefix: 'route',
      })
    : null;
  const projectVerification = useIndexedContext
    ? await readProjectVerificationFingerprint(rootDir)
    : null;
  const requestKey = buildRouteRequestKey({
    commandNamespace,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? null,
    activeSkills: preparedRoute.activeSkills,
    routingContext: preparedRoute.routingContext,
    previousContextSnapshot,
    recentOutputSnapshot,
  });
  const reusableState = reuseSharedRouteState({
    previousState,
    requestKey,
  });
  const routeCacheEntry = previousStateOwnershipBlocked
    ? null
    : await readRecentCacheEntry(routeCachePath, requestKey, {
        maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
        touch: false,
      });
  const cachedRouteState = reuseSharedRouteState({
    previousState: routeCacheEntry,
    requestKey,
  });
  const cachedRouteStateOwnershipBlocked = hasRouteStateOwner(routeCacheEntry)
    && !isRouteStateCompatible(routeCacheEntry, sessionId);
  const canPersistRouteState = !previousStateOwnershipBlocked;
  const canPersistCachedRouteState = !cachedRouteStateOwnershipBlocked;

  if (reusableState) {
    printRouteState(reusableState);
    return;
  }

  if (cachedRouteState && canPersistCachedRouteState) {
    // Advisory hit-count touch — an EACCES/ENOSPC under the lock must never
    // lose the cached route; skip the touch and keep going.
    try {
      await readRecentCacheEntry(routeCachePath, requestKey, {
        maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
        touch: true,
      });
    } catch (error) {
      console.error(`route-task: state persist degraded — ${error?.message ?? error}`);
    }
  }

  if (cachedRouteState) {
    const rescuedRouteSummary = cachedRouteState.routeSummary
      ? {
          ...cachedRouteState.routeSummary,
          continuationState: advanceContinuationState(
            cachedRouteState.routeSummary.continuationState ?? null,
            cachedRouteState.routeSummary.continuationState ?? null,
            resolveEscalationSettings(escalationConfig),
          ),
        }
      : null;
    if (rescuedRouteSummary) {
      // FR-005: the rescued summary IS the previous route state — merge its
      // persisted riskEscalation with current evidence (monotonic, idempotent).
      const riskEscalation = computeRiskEscalation({
        routeSummary: rescuedRouteSummary,
        previousRouteSummary: cachedRouteState.routeSummary,
        config: escalationConfig,
      });
      if (riskEscalation) {
        rescuedRouteSummary.riskEscalation = riskEscalation;
      } else {
        delete rescuedRouteSummary.riskEscalation;
      }
      applyRescueBiasToRouteSummary(rescuedRouteSummary);
      applyEscalationToRouteSummary(rescuedRouteSummary, {
        config: escalationConfig,
        targetFile: cachedRouteState.routingContext?.targetFile ?? null,
      });
      appendRiskEscalationSegment(rescuedRouteSummary);
    }
    const sharedState = {
      ...cachedRouteState,
      ...(sessionId ? { sessionId } : {}),
      source: 'task-route',
      ts: Date.now(),
      requestKey,
      routeSummary: rescuedRouteSummary,
    };
    sharedState.fingerprint = buildRouteStateFingerprint(sharedState);
    if (canPersistCachedRouteState) {
      // Advisory persistence — an EACCES/ENOSPC under the lock must never lose
      // the printed route; degrade to stderr and print anyway.
      try {
        await persistSharedRouteState(sharedStatePath, sharedState);
        await appendRouteAuditEntry(routeAuditPath, buildRouteAuditEntry({
          state: sharedState,
        }));
      } catch (error) {
        console.error(`route-task: state persist degraded — ${error?.message ?? error}`);
      }
    }
    printRouteState(sharedState);
    return;
  }

  const helperCacheSnapshot = await readHelperCacheSnapshot({
    rootDir,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? '',
    routingContext: preparedRoute.routingContext,
    useIndexedContext,
  });
  const route = await finalizeTaskRoute({
    rootDir,
    commandNamespace,
    preparedRoute,
    projectVerification,
    cachedContextResult: helperCacheSnapshot.contextResult,
    cachedVerificationPlan: helperCacheSnapshot.verificationPlan,
    useIndexedContext,
    previousContextSnapshot,
    recentOutputSnapshot,
    previousRouteSummary: previousState?.routeSummary ?? null,
    escalationConfig,
    sessionId,
    indexGeneratedAtMs,
  });
  await seedHelperCaches({
    rootDir,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? '',
    helperCacheSnapshot,
    route,
  });

  const sharedState = createSharedRouteState({
    route,
    source: 'task-route',
    requestKey,
    indexGeneratedAtMs,
    sessionId,
  });
  if (canPersistRouteState) {
    // Advisory persistence — an EACCES/ENOSPC under the lock must never lose
    // the printed route; degrade to stderr and print anyway.
    try {
      await persistSharedRouteState(sharedStatePath, sharedState);
      await appendRouteAuditEntry(routeAuditPath, buildRouteAuditEntry({
        route,
        state: sharedState,
      }));
      await writeRecentCacheEntry(routeCachePath, compactRouteCacheState(sharedState), {
        maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
      });
    } catch (error) {
      console.error(`route-task: state persist degraded — ${error?.message ?? error}`);
    }
  }

  printRouteState(sharedState);

  // 3.3.0: Codex has no hook lifecycle — route-task is the one helper it runs
  // per task, so it doubles as the self-improve trigger there. Fire-and-forget:
  // detached child, rate-limited inside the trigger, never throws. Opt out
  // with UKIT_SELF_IMPROVE=0 (tests/CI) or learning.selfImprove.enabled:false.
  if (process.env.UKIT_SELF_IMPROVE !== '0') {
    try {
      const { triggerSelfImprove } = await import('../runtime/self-improve-trigger.mjs');
      triggerSelfImprove({ projectRoot: rootDir });
    } catch {
      // background work only — a missing/broken trigger never affects routing
    }
  }
}

async function ensureFreshIndex({ rootDir, logPrefix, signal = null, deadlineMs = null, discoverySnapshot = null } = {}) {
  if (typeof indexCore.ensureIndexFresh === 'function') {
    // Cross-process build lock + staleness re-check live in index-core (C80-07).
    return indexCore.ensureIndexFresh({ rootDir, logPrefix, signal, deadlineMs, discoverySnapshot });
  }
  // Fallback for stubbed/legacy index-cores (tests inject minimal modules).
  const discoveryOptions = {
    ...(signal ? { signal } : {}),
    ...(Number.isFinite(deadlineMs) && deadlineMs > 0 ? { deadlineMs } : {}),
  };
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = lastRefreshMs === null
    ? true
    : typeof indexCore.isIndexStale === 'function'
      ? await indexCore.isIndexStale({
          rootDir,
          maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS,
          now: Date.now(),
          generatedAtMs: lastRefreshMs,
          ...discoveryOptions,
        })
      : (Date.now() - lastRefreshMs) > DEFAULT_INDEX_CACHE_MAX_AGE_MS;
  if (!stale) return lastRefreshMs;
  const summary = await buildCodeIndex({ rootDir, ...discoveryOptions, discoverySnapshot });
  if (lastRefreshMs !== null) {
    console.log(`[ukit:${logPrefix}] stale index refreshed (last=${new Date(lastRefreshMs).toISOString()})`);
  } else {
    console.log(`[ukit:${logPrefix}] stale index refreshed (no previous cache timestamp)`);
  }
  return Number.isFinite(summary?.generatedAtMs)
    ? summary.generatedAtMs
    : getIndexArtifactGeneratedAt({ rootDir });
}

async function prepareTaskRoute({
  rootDir = process.cwd(),
  promptText = '',
  commandText = '',
  targetFile = null,
  taskType = null,
  adapter = 'claude',
  lastExplicitUserPromptText = '',
  visionFlag = false,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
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
    signalText: buildNormalizedRouteSignalText(normalizedPrompt, normalizedCommand),
  });
  const preservedPrompt = normalizedPrompt || String(lastExplicitUserPromptText || '').trim();
  const visionInfo = await resolveVisionLane({
    rootDir: absoluteRoot,
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    visionFlag: Boolean(visionFlag),
  });

  return {
    rootDir: absoluteRoot,
    activeSkills,
    routingContext: {
      adapter: String(adapter || 'claude').trim() || 'claude',
      promptText: normalizedPrompt,
      lastExplicitUserPromptText: preservedPrompt,
      commandText: normalizedCommand,
      targetFile: normalizedTarget,
      contextIntent,
      taskType: inferredTaskType,
      intentMode,
      executionScores,
      executionCandidates,
      executionMode,
      visionLane: Boolean(visionInfo?.visionLane),
      visionReason: visionInfo?.visionReason ?? null,
      visionModel: visionInfo?.visionModel ?? null,
      visionAdvisory: visionInfo?.visionAdvisory ?? null,
    },
  };
}

// --- M07 decision-plane shadow hook (TASK-005, SPEC §5 FR-008/FR-011) ----------
// Stage-gated adapter call at route finalize. 'off' (or enabled:false) → zero
// adapter invocation, zero output change. Any other stage → the standalone
// unic-decision.mjs CLI is spawned once with a bounded batch, its typed result
// is folded into a redacted receipt (codes/bands only — never prompts, state
// text, or raw probabilities), the receipt rides routeSummary.decisionPlane
// additively, and one row is appended to .ukit/storage/decisions.tsv via
// execution-ledger's appendDecision. Deterministic policy stays authoritative:
// the shadow answer never rewrites a route field. Every failure path is
// fail-silent to the deterministic baseline.
const UNIC_DECISION_CLI_PATH = path.join(__routeTaskDir, 'unic-decision.mjs');
const DECISION_SHADOW_TIMEOUT_CAP_MS = 3000;

// Route-side shadow questions — mirror of the DECISION_REGISTRY entries owned
// by taskRouting outside the preflight bundle (src/decision/registry.js).
// Candidates are protocol-local labels, not user-facing prose.
const ROUTE_SHADOW_QUESTIONS = Object.freeze([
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

// Probability → band for receipts. Bands only; raw probabilities never leave
// the adapter result.
function probabilityBand(value) {
  if (!Number.isFinite(value)) return 'unknown';
  if (value >= 0.8) return 'high';
  if (value >= 0.5) return 'medium';
  return 'low';
}

// Deterministic baselines the shadow answers are compared against. Only fields
// the deterministic route already computes; null baseline → 'unknown'.
function shadowBaselineFor(decisionKey, routeSummary) {
  if (decisionKey === 'route.intent-kind.v1') return routeSummary?.intent?.kind ?? null;
  if (decisionKey === 'route.rigor.v1') return routeSummary?.execution?.rigor ?? null;
  if (decisionKey === 'resume.next-action.v1') return routeSummary?.nextActionType ?? null;
  // Verification depth: routeSummary carries neither verificationRecommendation
  // nor resolvedVerificationPlan (the plan lives on the outer route result at
  // ~:2412, and its `mode` uses a different vocabulary — docs-only/
  // targeted-tests-first/… — NOT a depth). Baseline resolves null → agreement
  // 'unknown'; bands still record.
  if (decisionKey === 'verify.depth.v1') {
    return routeSummary?.verificationRecommendation?.depth
      ?? routeSummary?.resolvedVerificationPlan?.depth
      ?? null;
  }
  return null;
}

// Map a validated answer value onto its candidate label. Choice answers already
// carry the label; score answers carry a 1-based integer over the question's
// ordered candidates (2 → 'r1'). Returns null when no label can be resolved.
function answerCandidateLabel(answer, question) {
  if (question?.kind === 'score') {
    const candidates = Array.isArray(question.candidates) ? question.candidates : [];
    return Number.isInteger(answer?.value) ? candidates[answer.value - 1] ?? null : null;
  }
  return typeof answer?.value === 'string' ? answer.value : null;
}

// Fold a CLI batch result into the redacted receipt shape (FR-009):
// {decisionKeys, probabilityBands, outcomeClass, checkpoint, latencyClass,
//  fallbackCode, agreement}. Never carries state text, prompts, or secrets.
function buildDecisionShadowReceipt({ stage, result, routeSummary, questions = [] }) {
  const questionByKey = new Map(questions.map((q) => [q.decisionKey, q]));
  const answers = Array.isArray(result?.answers) ? result.answers : [];
  const probabilityBands = {};
  let compared = 0;
  let agreed = 0;
  for (const answer of answers) {
    if (answer?.validationStatus !== 'valid') continue;
    const label = answerCandidateLabel(answer, questionByKey.get(answer.decisionKey));
    const selectedProbability = label === null ? null : answer.probabilities?.[label];
    probabilityBands[answer.decisionKey] = probabilityBand(selectedProbability);
    const baseline = shadowBaselineFor(answer.decisionKey, routeSummary);
    if (label !== null && baseline !== null && baseline !== undefined) {
      compared += 1;
      if (label.toLowerCase() === String(baseline).toLowerCase()) agreed += 1;
    }
  }
  const agreement = compared === 0
    ? 'unknown'
    : agreed === compared ? 'agree' : agreed === 0 ? 'disagree' : 'mixed';
  return {
    stage,
    outcomeClass: result?.status ?? 'unavailable',
    decisionKeys: answers.map((a) => a?.decisionKey).filter(Boolean),
    probabilityBands,
    checkpoint: result?.checkpoint ?? null,
    latencyClass: result?.latencyClass ?? 'unknown',
    fallbackCode: result?.fallbackCode ?? null,
    agreement,
  };
}

/**
 * Run the decision-plane shadow adapter for a finalized route. Returns the
 * redacted receipt, or null when the plane is off / no family is enabled.
 * Deadline-bounded (spawn timeout capped at DECISION_SHADOW_TIMEOUT_CAP_MS);
 * every failure degrades to a receipt with outcomeClass 'unavailable' —
 * never throws, never blocks the route.
 */
export async function runRouteDecisionShadow({
  rootDir = process.cwd(),
  config = null,
  routeSummary = null,
  routingContext = {},
  spawnImpl = spawnSync,
  appendDecisionImpl = null,
  now = () => Date.now(),
} = {}) {
  const stage = resolveDecisionPlaneStage(config);
  if (stage === 'off') return null;
  const questions = buildShadowDecisionQuestions(config);
  if (questions.length === 0) {
    return { stage, outcomeClass: 'skipped', decisionKeys: [], probabilityBands: {},
      checkpoint: null, latencyClass: 'unknown', fallbackCode: 'no-enabled-families',
      agreement: 'unknown' };
  }

  const cliPath = process.env.UKIT_DECISION_CLI_PATH || UNIC_DECISION_CLI_PATH;
  const timeoutMs = Math.min(
    (Number.isFinite(config?.decisionPlane?.timeoutMs)
      ? config.decisionPlane.timeoutMs
      : DECISION_SHADOW_TIMEOUT_CAP_MS) + 1000,
    DECISION_SHADOW_TIMEOUT_CAP_MS + 1000,
  );
  const batch = {
    batchId: `route-shadow-${now().toString(36)}`,
    boundary: 'route',
    deadlineMs: Math.max(500, timeoutMs - 1000),
    statePacket: {
      stateVersion: 1,
      taskClass: routingContext.taskClass ?? routingContext.taskType ?? 'unknown',
      intentSignals: routingContext.intentMode ? [routingContext.intentMode] : [],
      targetClass: routingContext.targetFile ? 'file-target' : 'no-target',
      execution: routeSummary?.executionMode ? { mode: routeSummary.executionMode } : {},
      riskSignals: routeSummary?.riskFloor?.codes ?? [],
    },
    questions,
  };

  let result = null;
  const startedAt = now();
  try {
    const spawned = spawnImpl(
      process.execPath,
      [cliPath, '--root', rootDir],
      {
        cwd: rootDir,
        input: JSON.stringify(batch),
        encoding: 'utf8',
        timeout: timeoutMs,
      },
    );
    if (spawned && !spawned.error && spawned.status === 0 && spawned.stdout) {
      result = JSON.parse(spawned.stdout);
    } else {
      result = { status: 'unavailable', fallbackCode: 'adapter-spawn-failed' };
    }
  } catch {
    result = { status: 'unavailable', fallbackCode: 'adapter-spawn-failed' };
  }
  if (!result || typeof result !== 'object') {
    result = { status: 'unavailable', fallbackCode: 'malformed-response' };
  }
  if (result.latencyClass == null) {
    const elapsed = now() - startedAt;
    result = {
      ...result,
      latencyClass: elapsed < 250 ? 'fast' : elapsed < 2000 ? 'normal' : 'slow',
    };
  }

  const receipt = buildDecisionShadowReceipt({ stage, result, routeSummary, questions });
  // Append-only receipt row (decisions.tsv): codes/bands only via the ledger's
  // typed receipt writer (statically imported above alongside recordLedgerEvent).
  try {
    const append = appendDecisionImpl ?? appendDecisionReceipt;
    await append(rootDir, {
      kind: 'shadow',
      boundary: 'route',
      stage,
      outcomeClass: receipt.outcomeClass,
      checkpoint: receipt.checkpoint,
      latencyClass: receipt.latencyClass,
      decisionKeys: receipt.decisionKeys,
      agreement: receipt.agreement,
      fallbackCode: receipt.fallbackCode,
      now: now(),
    });
  } catch {
    // Receipt loss is advisory — never fail the route over telemetry.
  }
  return receipt;
}

// --- M04.1 resumable run emit (TASK-007, SPEC §5 FR-013..FR-015) --------------
// At route finalize, stage != 'off' persists/updates the C10 record under
// .ukit/storage/runs/<taskId>.json through resumable-run.mjs's fail-closed
// lock/journal path, then lands a bounded `resumable-run` pointer event on the
// execution ledger. Stage 'off' (or absent/malformed) returns null before any
// I/O — the route stays byte-identical. Every failure is advisory: routing never
// fails over run-state persistence.

// Same absent/malformed → 'off' contract as the routing.* stage resolvers; the
// stage key lives under continuity.resumableRun (TASK-001 config block).
export function resolveResumableRunStage(config = null) {
  const stage = config?.continuity?.resumableRun?.stage;
  return ROUTE_SCHEMA_STAGES.has(stage) ? stage : 'off';
}

// The logical task boundary is the explicit user prompt — a new prompt means a
// new task, so the persisted record resets instead of merging stale plans.
// Hashed: prompt text never persists (C10 redaction contract).
function resumableTaskBoundary(routingContext = {}) {
  const text = String(
    routingContext.lastExplicitUserPromptText ?? routingContext.promptText ?? '',
  ).trim();
  return text
    ? crypto.createHash('sha256').update(text).digest('hex').slice(0, 32)
    : 'no-prompt';
}

// Session-scoped when a session id exists (one record file per session, reset by
// taskBoundary); prompt-scoped otherwise so concurrent anonymous routes never
// collide on a shared 'default' file.
function resumableTaskId({ sessionId = null, taskBoundary }) {
  return safeTaskId(sessionId || `prompt-${taskBoundary}`);
}

// Merge semantics: within the same taskBoundary the record is UPDATED — plans
// (hypotheses/decisions/failures) and completed receipts carry forward; a new
// boundary starts a fresh record. The phase that just completed is appended to
// completedBlocks when it changes.
function buildResumableRunRecord({
  taskId,
  taskBoundary,
  routeSummary,
  previousRecord = null,
  sourceSnapshot,
}) {
  const previous = previousRecord && previousRecord.taskBoundary === taskBoundary
    ? previousRecord
    : null;
  const phase = String(
    routeSummary?.continuationState?.nextMilestone
      ?? routeSummary?.nextActionType
      ?? 'routed',
  ).slice(0, 512);
  const completedBlocks = [...(previous?.workflow?.completedBlocks ?? [])];
  const previousPhase = previous?.workflow?.phase;
  if (previousPhase && previousPhase !== phase && !completedBlocks.includes(previousPhase)) {
    completedBlocks.push(previousPhase);
  }
  const nextAction = routeSummary?.nextActionCommand ?? routeSummary?.nextActionType ?? null;
  return {
    schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
    taskId,
    taskBoundary,
    route: {
      routeVersion: String(ROUTE_VERSION),
      mode: String(routeSummary?.executionMode ?? 'unknown'),
      rigor: String(routeSummary?.execution?.rigor ?? 'unresolved'),
      contractVersion: String(ROUTE_CONTRACT_VERSION),
    },
    budget: {
      policyVersion: String(routeSummary?.ceremonyBudget?.policyVersion ?? ROUTE_CONTRACT_VERSION),
      consumed: 0,
      remaining: Number.isFinite(routeSummary?.ceremonyBudget?.limits?.maxReadPasses)
        ? routeSummary.ceremonyBudget.limits.maxReadPasses
        : 0,
    },
    workflow: {
      workflowId: String(routeSummary?.workflowPolicyName ?? 'route'),
      workflowVersion: 'v1',
      phase,
      completedBlocks,
    },
    invariants: previous?.invariants ?? [],
    hypotheses: previous?.hypotheses ?? [],
    decisions: previous?.decisions ?? [],
    evidenceRefs: previous?.evidenceRefs ?? [],
    escalationHistory: previous?.escalationHistory ?? [],
    unresolvedFailures: previous?.unresolvedFailures ?? [],
    nextAction: typeof nextAction === 'string' ? nextAction.slice(0, 512) : null,
    sourceSnapshot,
  };
}

/**
 * Emit/update the C10 record at route finalize. Returns the bounded pointer
 * ({taskId, taskBoundary, stage, status}) that rides routeSummary.resumableRun
 * additively, or null when the stage is off. Never throws.
 */
export async function emitResumableRun({
  rootDir = process.cwd(),
  config = null,
  routeSummary = null,
  routingContext = {},
  sessionId = null,
  indexGeneratedAtMs = null,
  projectVerification = null,
  signal = null,
  deadlineMs = null,
} = {}) {
  const stage = resolveResumableRunStage(config);
  if (stage === 'off') return null;
  try {
    const taskBoundary = resumableTaskBoundary(routingContext);
    const taskId = resumableTaskId({ sessionId, taskBoundary });
    const fingerprint = await resumableRunSourceFingerprint(rootDir, { indexGeneratedAtMs });
    const sourceSnapshot = {
      source: String(projectVerification?.fingerprint ?? 'none'),
      ...fingerprint,
    };
    // Read-then-write: within the same boundary the record is updated (plans and
    // receipts carry forward); a boundary change reads 'absent' → fresh record.
    const resumed = await readResumableRun(rootDir, { taskId, taskBoundary });
    const previousRecord = resumed.status === 'fresh' || resumed.status === 'stale'
      ? resumed.record
      : null;
    const record = buildResumableRunRecord({
      taskId,
      taskBoundary,
      routeSummary,
      previousRecord,
      sourceSnapshot,
    });
    const write = await writeResumableRun(rootDir, record, {
      signal,
      deadlineMs: deadlineMs ?? undefined,
      config: { continuity: { resumableRun: { stage } } },
    });
    const status = write.ok
      ? 'written'
      : (write.journaled ? 'journaled' : `skipped-${write.reason ?? 'unknown'}`);
    const pointer = { taskId, taskBoundary, stage, status };
    // Ledger pointer event — same fail-closed journal discipline; advisory only.
    try {
      await recordLedgerEvent(
        { type: 'resumable-run', run: { ...pointer, updatedAt: record.updatedAt ?? Date.now() } },
        {
          projectRoot: rootDir,
          payload: sessionId ? { session_id: sessionId } : {},
          signal,
          deadlineMs: deadlineMs ?? undefined,
        },
      );
    } catch {
      // ledger pointer loss is advisory — the record itself is already durable
    }
    return pointer;
  } catch {
    return null; // persistence must never fail the route
  }
}

async function finalizeTaskRoute({
  rootDir = process.cwd(),
  commandNamespace = '.claude',
  preparedRoute,
  projectVerification = null,
  cachedContextResult = null,
  cachedVerificationPlan = null,
  useIndexedContext = true,
  previousContextSnapshot = null,
  recentOutputSnapshot = null,
  previousRouteSummary = null,
  escalationConfig = null,
  sessionId = null,
  indexGeneratedAtMs = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const activeSkills = preparedRoute?.activeSkills ?? [];
  const routingContext = preparedRoute?.routingContext ?? {};
  const selectedIds = activeSkills.map((entry) => entry.id);
  const {
    contextIntent,
    targetFile: normalizedTarget,
    taskType: inferredTaskType,
  } = routingContext;
  const contextResult = useIndexedContext
    ? cachedContextResult ?? (
        contextIntent || normalizedTarget
          ? await resolveContext({
              rootDir: absoluteRoot,
              intent: contextIntent,
              targetFile: normalizedTarget,
              taskType: inferredTaskType,
            })
          : null
      )
    : null;
  const enrichedContextResult = expandRouteContext(contextResult);
  const verificationSnapshot = useIndexedContext
    ? projectVerification ?? await readProjectVerificationFingerprint(absoluteRoot)
    : null;
  const verificationPlan = useIndexedContext
    ? cachedVerificationPlan ?? await deriveVerificationPlan({
        rootDir: absoluteRoot,
        intent: contextIntent,
        targetFile: normalizedTarget,
        taskType: inferredTaskType,
        contextResult: enrichedContextResult,
        skillIds: selectedIds,
        fingerprintEntries: verificationSnapshot.entries,
        pkg: verificationSnapshot.pkg,
      })
    : null;
  const contextCommand = buildHelperCommand({ commandNamespace, scriptName: 'resolve-context.mjs', intent: contextIntent, targetFile: normalizedTarget, taskType: inferredTaskType });
  const verifyCommand = buildHelperCommand({ commandNamespace, scriptName: 'verify-context.mjs', intent: contextIntent, targetFile: normalizedTarget, taskType: inferredTaskType });
  const contextRecommendation = useIndexedContext
    ? {
        command: contextCommand,
        preview: enrichedContextResult ? summarizeContext(enrichedContextResult) : null,
      }
    : null;
  const verificationRecommendation = verificationPlan
    ? {
        ...verificationPlan,
        helperCommand: verifyCommand,
      }
    : null;
  const nextAction = deriveNextAction({
    activeSkills,
    contextRecommendation,
    verificationRecommendation,
  });
  // SPEC FR-009 mirror: project playbook > user playbook > builtin. resolveWorkflowPolicy
  // already falls back to the builtin table, so null only means the lane has no policy.
  const workflowPolicyName = WORKFLOW_POLICY_BY_MODE[routingContext.executionMode] ?? null;
  const resolvedWorkflowPolicy = workflowPolicyName
    ? await resolveWorkflowPolicy(workflowPolicyName, { projectRoot: absoluteRoot })
    : null;
  const routeSummary = buildRouteSummary({
    activeSkills,
    routingContext,
    contextRecommendation,
    verificationRecommendation,
    nextAction,
    routeSchemaStage: resolveRouteSchemaStage(escalationConfig),
    runtimeConfig: escalationConfig,
    resolvedWorkflowPolicy,
  });
  routeSummary.continuationState = advanceContinuationState(
    routeSummary.continuationState,
    previousRouteSummary?.continuationState ?? null,
    resolveEscalationSettings(escalationConfig),
  );
  // FR-005: merge risk evidence with the persisted previous riskEscalation AFTER
  // advanceContinuationState (stuckRisk is already advanced). Stage 'off'
  // returns null → the field is dropped, not carried forward.
  const riskEscalation = computeRiskEscalation({
    routeSummary,
    previousRouteSummary,
    config: escalationConfig,
  });
  if (riskEscalation) {
    routeSummary.riskEscalation = riskEscalation;
  } else {
    delete routeSummary.riskEscalation;
  }
  applyRescueBiasToRouteSummary(routeSummary);
  applyEscalationToRouteSummary(routeSummary, {
    config: escalationConfig,
    targetFile: routingContext.targetFile ?? null,
  });
  appendRiskEscalationSegment(routeSummary);
  // M07 (TASK-005): stage-gated decision-plane shadow call. 'off' → null and
  // nothing else happens (byte-identical route); any other stage → bounded
  // adapter batch, redacted receipt attached additively, decisions.tsv row.
  const decisionShadow = await runRouteDecisionShadow({
    rootDir: absoluteRoot,
    config: escalationConfig,
    routeSummary,
    routingContext,
  });
  if (decisionShadow) {
    routeSummary.decisionPlane = decisionShadow;
  }
  // M04.1 (TASK-007): stage-gated resumable-run emit. 'off' → null and nothing
  // else happens (byte-identical route); any other stage → the C10 record is
  // persisted/updated under .ukit/storage/runs/ and a bounded pointer lands on
  // the execution ledger. The pointer rides routeSummary.resumableRun so the
  // shared route state carries the taskId reinject-context resumes from.
  const resumableRun = await emitResumableRun({
    rootDir: absoluteRoot,
    config: escalationConfig,
    routeSummary,
    routingContext,
    sessionId,
    indexGeneratedAtMs,
    projectVerification,
  });
  if (resumableRun) {
    routeSummary.resumableRun = resumableRun;
  }
  const approachSelector = routeSummary?.approachSelector ?? null;

  return {
    activeSkills,
    routingContext,
    approachSelector,
    previousContext: previousContextSnapshot,
    recentOutput: recentOutputSnapshot,
    contextRecommendation,
    verificationRecommendation,
    resolvedContextResult: contextResult,
    resolvedVerificationPlan: verificationPlan,
    nextAction,
    routeSummary,
  };
}

function printRouteState(state) {
  const compactSummary = formatDisplayRouteSummary(state.routeSummary, state.routingContext);
  const nextDisplay = formatDisplayNextAction(state.routeSummary);
  const previousContextDisplay = formatDisplayPreviousContext(state.previousContext);
  const recentOutputDisplay = formatDisplayRecentOutput(state.recentOutput);
  const helperDisplay = formatDisplayHelperHint(state.routeSummary, compactSummary);
  console.log('[ukit:route]');
  console.log(`skills: ${(state.activeSkills ?? []).map((item) => item.id).join(', ') || 'none'}`);
  if (previousContextDisplay) {
    console.log(`previous-context: ${previousContextDisplay}`);
  }
  if (recentOutputDisplay) {
    console.log(`recent-output: ${recentOutputDisplay}`);
  }
  console.log(`summary: ${compactSummary}`);
  if (state.routeSummary?.executionContract?.modelTier) {
    console.log(`modelTier: ${state.routeSummary.executionContract.modelTier}`);
  }
  if (state.routeSummary?.tierLane?.instruction) {
    console.log(`tierLane: ${state.routeSummary.tierLane.instruction}`);
  }
  if (state.routeSummary?.escalatedTier) {
    console.log(`escalatedTier: ${state.routeSummary.escalatedTier}`);
    if (state.routeSummary.escalationReason) {
      console.log(`escalationReason: ${state.routeSummary.escalationReason}`);
    }
  }
  if (state.routeSummary?.visionLane) {
    console.log(`visionLane: ${state.routeSummary.visionLane}`);
    if (state.routeSummary.visionModel) {
      console.log(`visionModel: ${state.routeSummary.visionModel}`);
    }
    if (state.routeSummary.visionReason) {
      console.log(`visionReason: ${state.routeSummary.visionReason}`);
    }
    if (state.routeSummary.visionAdvisory) {
      console.log(`visionAdvisory: ${state.routeSummary.visionAdvisory}`);
    }
  }
  if (nextDisplay) {
    console.log(`next: ${nextDisplay}`);
  }
  if (state.routeSummary?.delegateHint) {
    console.log(`delegate: ${state.routeSummary.delegateHint}`);
  }
  if (helperDisplay) {
    console.log(`helper: ${helperDisplay}`);
  }
  // v3 advisory blocks (SPEC-playbook-todo / SPEC-principle-index / SPEC-model-roles):
  // additive stdout text, byte-stable for unchanged config.
  if (state.routeSummary?.workflowPolicyName) {
    console.log(`workflow: ${state.routeSummary.workflowPolicyName} — copy steps verbatim into your todo list; skipped steps keep skip:<reason>`);
  }
  if (state.routeSummary?.workflowPolicy) {
    console.log(state.routeSummary.workflowPolicy);
  }
  if (state.routeSummary?.principleIndex) {
    console.log(state.routeSummary.principleIndex);
  }
  if (state.routeSummary?.modelRolesBlock) {
    console.log(state.routeSummary.modelRolesBlock);
  }
}

function hasRouteSummaryField(routeSummary, field) {
  return Boolean(
    routeSummary
    && typeof routeSummary === 'object'
    && Object.prototype.hasOwnProperty.call(routeSummary, field),
  );
}

function extractRouteLineSegment(line, label) {
  if (typeof line !== 'string' || !line.trim()) {
    return null;
  }

  const match = line.match(new RegExp(`(?:^|\\|\\s*)${label}=([^|]+)`, 'i'));
  return match ? `${label}=${String(match[1] || '').trim()}` : null;
}

function extractRouteLineValue(line, label) {
  const segment = extractRouteLineSegment(line, label);
  return segment ? String(segment.slice(label.length + 1) || '').trim() : '';
}

function formatDisplayRouteSummary(routeSummary = null, routingContext = {}) {
  const line = String(routeSummary?.line ?? '').trim();
  const taskSegment = routingContext?.taskType
    ? `task=${routingContext.taskType}`
    : extractRouteLineSegment(line, 'task');
  const policySegment = routeSummary?.policyMode
    ? `policy=${routeSummary.policyMode}`
    : (
      hasRouteSummaryField(routeSummary, 'policyMode')
        ? null
        : extractRouteLineSegment(line, 'policy')
    );

  const segments = [
    taskSegment,
    extractRouteLineSegment(line, 'handoff'),
    extractRouteLineSegment(line, 'targets'),
    extractRouteLineSegment(line, 'docs'),
    extractRouteLineSegment(line, 'tests'),
    extractRouteLineSegment(line, 'styles'),
    policySegment,
  ].filter(Boolean);

  return segments.join(' | ') || 'none';
}

function formatDisplayNextAction(routeSummary = null) {
  if (!routeSummary || typeof routeSummary !== 'object') {
    return '';
  }

  const nextActionCommand = String(routeSummary.nextActionCommand ?? '').trim();
  if (nextActionCommand) {
    return nextActionCommand;
  }

  const nextActionType = String(routeSummary.nextActionType ?? '').trim();
  if (
    !nextActionType
    || nextActionType === 'read-skill-instructions'
    || nextActionType === 'pull-indexed-context'
  ) {
    return '';
  }

  return nextActionType;
}

function formatDisplayPreviousContext(previousContext = null) {
  const line = typeof previousContext?.line === 'string' ? previousContext.line.trim() : '';
  if (!line) {
    return '';
  }

  return line
    .split(/\s+\|\s+/)
    .map((segment) => String(segment || '').trim())
    .filter(Boolean)
    .map((segment) => segment
      .replace(/^\[(project|session|user)\]\s*/i, (_, label) => `${String(label || '').toLowerCase()}=`)
      .replace(/\s+—\s+/g, '; ')
      .replace(/\b(decisions|rules|outcome|actions|next):\s*/gi, '$1=')
      .replace(/\(\+(\d+)\s+more\)/gi, '+$1 more'))
    .join(' | ');
}

function formatDisplayRecentOutput(recentOutput = null) {
  const line = typeof recentOutput?.line === 'string' ? recentOutput.line.trim() : '';
  if (!line) {
    return '';
  }

  return line
    .replace(/^-\s*/, '')
    .replace(/^Recent command:\s*/i, 'cmd=')
    .replace(/\s+\|\s+-\s+/g, ' | ')
    .trim();
}

function formatDisplayHelperHint(routeSummary = null, compactSummary = '') {
  if (!routeSummary || typeof routeSummary !== 'object') {
    return '';
  }

  if (String(routeSummary.nextActionCommand ?? '').trim()) {
    return '';
  }

  if (String(routeSummary.nextActionType ?? '').trim() === 'pull-indexed-context') {
    return '';
  }

  let helperHint = String(routeSummary.helperHint ?? '').trim().replace(/\s+/g, ' ');
  if (!helperHint) {
    return '';
  }

  const helperTargetMatch = helperHint.match(/(?:^|\s)target=([^\s]+)/);
  const summaryTargets = extractRouteLineValue(compactSummary, 'targets');
  if (helperTargetMatch && summaryTargets && summaryTargets === String(helperTargetMatch[1] || '').trim()) {
    helperHint = helperHint.replace(` target=${helperTargetMatch[1]}`, '');
  }

  return helperHint.trim();
}

async function seedHelperCaches({
  rootDir = process.cwd(),
  indexGeneratedAtMs = null,
  projectFingerprint = '',
  helperCacheSnapshot = null,
  route = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const routingContext = route?.routingContext ?? {};
  const normalizedIntent = String(routingContext.contextIntent ?? '').trim();
  const normalizedTargetFile = String(routingContext.targetFile ?? '').trim();
  const normalizedTaskType = String(routingContext.taskType ?? '').trim();

  if (!normalizedIntent && !normalizedTargetFile) {
    return;
  }

  const updatedAt = Date.now();
  const resolveContextResult = route?.resolvedContextResult ?? null;
  const verificationPlan = route?.resolvedVerificationPlan ?? null;
  const contextCacheHit = Boolean(helperCacheSnapshot?.contextCacheHit);
  const verificationCacheHit = Boolean(helperCacheSnapshot?.verificationCacheHit);

  if (resolveContextResult && !contextCacheHit) {
    const resolveContextCachePath = path.join(absoluteRoot, '.claude', 'ukit', 'resolve-context-cache.json');
    await writeRecentCacheEntry(resolveContextCachePath, {
      requestKey: buildResolveContextRequestKey({
        indexGeneratedAtMs,
        intent: normalizedIntent,
        targetFile: normalizedTargetFile,
        taskType: normalizedTaskType,
      }),
      updatedAt,
      result: resolveContextResult,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  if (verificationPlan && !verificationCacheHit) {
    const verifyContextCachePath = path.join(absoluteRoot, '.claude', 'ukit', 'verify-context-cache.json');
    await writeRecentCacheEntry(verifyContextCachePath, {
      requestKey: buildVerifyContextRequestKey({
        indexGeneratedAtMs,
        projectFingerprint,
        intent: normalizedIntent,
        targetFile: normalizedTargetFile,
        taskType: normalizedTaskType,
      }),
      updatedAt,
      result: verificationPlan,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }
}

async function readHelperCacheSnapshot({
  rootDir = process.cwd(),
  indexGeneratedAtMs = null,
  projectFingerprint = '',
  routingContext = {},
  useIndexedContext = true,
} = {}) {
  if (!useIndexedContext) {
    return {
      contextCacheHit: false,
      verificationCacheHit: false,
      contextResult: null,
      verificationPlan: null,
    };
  }

  const absoluteRoot = path.resolve(rootDir);
  const normalizedIntent = String(routingContext.contextIntent ?? '').trim();
  const normalizedTargetFile = String(routingContext.targetFile ?? '').trim();
  const normalizedTaskType = String(routingContext.taskType ?? '').trim();

  if (!normalizedIntent && !normalizedTargetFile) {
    return {
      contextCacheHit: false,
      verificationCacheHit: false,
      contextResult: null,
      verificationPlan: null,
    };
  }

  const resolveContextCachePath = path.join(absoluteRoot, '.claude', 'ukit', 'resolve-context-cache.json');
  const verifyContextCachePath = path.join(absoluteRoot, '.claude', 'ukit', 'verify-context-cache.json');
  const [cachedContextEntry, cachedVerificationEntry] = await Promise.all([
    readRecentCacheEntry(
      resolveContextCachePath,
      buildResolveContextRequestKey({
        indexGeneratedAtMs,
        intent: normalizedIntent,
        targetFile: normalizedTargetFile,
        taskType: normalizedTaskType,
      }),
      {
        maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
      },
    ),
    readRecentCacheEntry(
      verifyContextCachePath,
      buildVerifyContextRequestKey({
        indexGeneratedAtMs,
        projectFingerprint,
        intent: normalizedIntent,
        targetFile: normalizedTargetFile,
        taskType: normalizedTaskType,
      }),
      {
        maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
      },
    ),
  ]);

  return {
    contextCacheHit: Boolean(cachedContextEntry?.result),
    verificationCacheHit: Boolean(cachedVerificationEntry?.result),
    contextResult: cachedContextEntry?.result ?? null,
    verificationPlan: cachedVerificationEntry?.result ?? null,
  };
}

async function selectActiveSkills({ rootDir, promptText, commandText, targetFile, intentMode = null }) {
  const routeSignals = {
    promptRawText: String(promptText || '').toLowerCase(),
    promptNormalizedText: buildNormalizedRouteSignalText(promptText),
    commandRawText: String(commandText || '').toLowerCase(),
    commandNormalizedText: buildNormalizedRouteSignalText(commandText),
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
    const { directText, normalizedText } = getSignalTexts(signal.type, routeSignals);
    signal.regex.lastIndex = 0;
    const directMatch = signal.regex.test(directText);
    signal.regex.lastIndex = 0;
    const normalizedMatch = !directMatch && Boolean(normalizedText) && signal.regex.test(normalizedText);
    if (!directMatch && !normalizedMatch) continue;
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
  const lower = buildNormalizedRouteSignalText(promptText, commandText);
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

function hasStatusUpdateSignal(lower, raw) {
  return /\b(update|refresh|write|sync|record|capture|summarize|summarise).{0,64}\b(status\.md|project status|current state|next candidates|session state)\b/.test(lower)
    || /\b(status\.md|project status).{0,64}\b(update|refresh|write|sync|record|capture|summarize|summarise)\b/.test(lower)
    || /\b(wrap up|handoff|end this session|ending this session|session summary|before final)\b/.test(lower)
    || /\b(cap nhat|ghi lai|tong ket|chot session|ban giao).{0,64}\b(status|trang thai|viec tiep theo)\b/.test(lower)
    || /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,64}\b(status|trạng thái|việc tiếp theo)\b/.test(raw);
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

async function deriveVerificationPlan({
  rootDir = process.cwd(),
  intent = '',
  targetFile = null,
  taskType = null,
  contextResult = null,
  skillIds = [],
  fingerprintEntries = [],
  pkg = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const context = contextResult ?? await resolveContext({
    rootDir: absoluteRoot,
    intent,
    targetFile,
    taskType,
  });

  const resolvedPkg = pkg ?? await readPackageJson(absoluteRoot);
  const scripts = resolvedPkg?.scripts && typeof resolvedPkg.scripts === 'object' ? resolvedPkg.scripts : {};
  const packageManager = detectPackageManager({ fingerprintEntries, pkg: resolvedPkg });
  const primaryTargets = unique([
    ...(context?.primaryTargets ?? []),
    ...(targetFile ? [targetFile] : []),
  ]);
  const relatedTests = unique([
    ...(context?.relatedTests ?? []),
    ...(targetFile && /\.(test|spec)\./.test(targetFile) ? [targetFile] : []),
  ]);
  const commands = [];
  const fallbackCommands = [];
  const reasons = [];
  const notes = [];
  const docsOnly = primaryTargets.length > 0
    && primaryTargets.every((filePath) => filePath.startsWith('docs/'));
  const risky = context?.taskType === 'non-trivial'
    || skillIds.some((skillId) => ['discover-security', 'repo-maintenance'].includes(skillId));

  let mode = 'minimal';

  if (docsOnly) {
    mode = 'docs-only';
    reasons.push('docsOnly');
    if (scripts.lint) {
      fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
    }
    notes.push('Docs-focused change: prefer docs syntax/format verification if available; broad test runs are not the default.');
  } else {
    if (relatedTests.length > 0) {
      mode = 'targeted-tests-first';
      reasons.push('relatedTests');
      if (scripts.test) {
        for (const testFile of relatedTests.slice(0, 2)) {
          commands.push(buildScriptCommand(packageManager, 'test', [testFile]));
        }
      } else {
        notes.push(`Run related tests first: ${relatedTests.slice(0, 2).join(', ')}`);
      }
    }

    if (risky) {
      reasons.push('riskySkillOrTask');
      if (scripts.test) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'test'));
      }
    }

    if (scripts.lint) {
      fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
    }
    if (scripts.typecheck) {
      fallbackCommands.push(buildScriptCommand(packageManager, 'typecheck'));
    }

    if (commands.length === 0 && scripts.test && risky) {
      mode = 'broader-verification';
      reasons.push('highRiskFallback');
      commands.push(buildScriptCommand(packageManager, 'test'));
    }

    // Non-empty floor (RULES.md test-selection §3): when nothing targeted and
    // no fallback resolved, the plan must still route the broadest test
    // script the project declares — an empty selection is never permitted.
    if (commands.length === 0 && fallbackCommands.length === 0) {
      const floorScript = scripts['test:release-core'] ? 'test:release-core' : (scripts.test ? 'test' : null);
      if (floorScript) {
        reasons.push('nonEmptyFloor');
        fallbackCommands.push(buildScriptCommand(packageManager, floorScript));
      }
    }
  }

  if (commands.length === 0 && fallbackCommands.length === 0) {
    notes.push('Match verification effort to scope; no project test/lint/typecheck scripts were detected.');
  }

  const summarizedContext = summarizeContext(context);
  const primaryCommandList = unique(commands);
  const fallbackCommandList = unique(fallbackCommands.filter((command) => !primaryCommandList.includes(command)));
  const reasonList = unique(reasons);

  return {
    taskType: context?.taskType ?? taskType ?? 'simple',
    packageManager,
    mode,
    commands: primaryCommandList,
    fallbackCommands: fallbackCommandList,
    reasons: reasonList,
    notes: unique(notes),
    executionPolicy: deriveExecutionPolicy({
      taskType: context?.taskType ?? taskType ?? 'simple',
      mode,
      commands: primaryCommandList,
      fallbackCommands: fallbackCommandList,
      reasons: reasonList,
      context: summarizedContext,
    }),
  };
}

function summarizeContext(contextResult) {
  return {
    primaryTargets: contextResult?.primaryTargets ?? [],
    analogFiles: contextResult?.analogFiles ?? [],
    sharedAbstractions: contextResult?.sharedAbstractions ?? [],
    relatedTests: contextResult?.relatedTests ?? [],
    styleFiles: contextResult?.styleFiles ?? [],
  };
}

function expandRouteContext(contextResult) {
  if (!contextResult) return contextResult;
  const directTestTargets = (contextResult.primaryTargets ?? []).filter(isTestLikeFile);
  if (directTestTargets.length === 0) return contextResult;
  return {
    ...contextResult,
    relatedTests: unique([
      ...(contextResult.relatedTests ?? []),
      ...directTestTargets,
    ]),
  };
}

function deriveNextAction({ activeSkills = [], contextRecommendation = null, verificationRecommendation = null }) {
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

function buildRouteSummary({
  activeSkills = [],
  routingContext = {},
  contextRecommendation = null,
  verificationRecommendation = null,
  nextAction = null,
  contextDocs = null,
  routeSchemaStage = 'off',
  runtimeConfig = null,
  resolvedWorkflowPolicy = null,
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
  // WS-C target-aware evidence: the completion ledger checks impact-evidence against these
  // files, so carry the full resolver list (target + primaryTargets + relatedTests), bounded
  // for compact route state. Absent when the route has no indexed context — the ledger then
  // falls back to its legacy any-read behaviour.
  const expectedSourceFiles = unique([
    ...(routingContext.targetFile ? [routingContext.targetFile] : []),
    ...(preview.primaryTargets ?? []),
    ...(preview.relatedTests ?? []),
  ].filter((filePath) => typeof filePath === 'string' && filePath.trim())).slice(0, 8);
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
  const tierLane = buildTierLane({ modelTier: executionContract?.modelTier ?? null });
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
  const visionLane = Boolean(routingContext.visionLane);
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
  const line = [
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
    tierLane,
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
    ...(expectedSourceFiles.length > 0 ? { expectedSourceFiles } : {}),
    intentMode: routingContext.intentMode ?? null,
    handoffFile,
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
    ...(visionLane ? {
      visionLane: true,
      visionReason: routingContext.visionReason ?? null,
      ...(routingContext.visionModel ? { visionModel: routingContext.visionModel } : {}),
      ...(routingContext.visionAdvisory ? { visionAdvisory: routingContext.visionAdvisory } : {}),
    } : {}),
    line: line || 'task=unknown',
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

  if (isInformationalPrompt({ promptText, commandText, scores })) {
    return 'informational';
  }

  if (
    releaseVerificationContinuation
    || ((intentMode === 'review-specific' || explicitReviewLead) && !scores.implementSignal)
  ) {
    return 'review-release';
  }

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
  const orderedModes = [
    'tiny-fix',
    'local-fix',
    'local-build',
    'find-cause',
    'shared-edit',
    'map-impact',
    'review-release',
  ];

  const index = orderedModes.indexOf(mode);
  return index >= 0 ? index : orderedModes.length;
}

function buildExecutionContract(executionMode = null) {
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
// Literal mirror of src/core/executionContracts.js resolveModelTier; parity is
// locked by tests/consistency/executionContractSync.test.js.
const MODEL_TIER_ORDER = ['lite', 'code', 'smart'];
const MODEL_TIER_EFFORT = {
  lite: 'low',
  code: 'medium',
  smart: 'high',
};

/**
 * Resolves {tier, effort, advisoryOnly} for a route. A 'high-risk' floor escalates
 * the tier one band (lite→code→smart, capped at smart) and forces effort 'high'.
 * Unknown mode → {tier:null, effort:null, advisoryOnly:true}. Missing/unknown
 * riskFloor → 'none'. Missing hostCapabilities → advisoryOnly:true (the route text
 * is all the host gets when it cannot bind model and effort).
 */
export function resolveModelTier({
  executionMode = null,
  riskFloor = null,
  hostCapabilities = null,
} = {}) {
  const baseTier = buildExecutionContract(executionMode)?.modelTier ?? null;
  if (!baseTier) {
    return { tier: null, effort: null, advisoryOnly: true };
  }
  const highRisk = riskFloor?.floor === 'high-risk';
  const tier = highRisk
    ? MODEL_TIER_ORDER[Math.min(MODEL_TIER_ORDER.indexOf(baseTier) + 1, MODEL_TIER_ORDER.length - 1)]
    : baseTier;
  return {
    tier,
    effort: highRisk ? 'high' : MODEL_TIER_EFFORT[tier],
    advisoryOnly: !(hostCapabilities?.canBindModel === true && hostCapabilities?.canBindEffort === true),
  };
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
  const policyByMode = {
    'tiny-fix': {
      riskLevel: 'minimal',
      contextPolicy: 'confirm-target-only',
    },
    'local-fix': {
      riskLevel: 'local',
      contextPolicy: 'bounded-local',
    },
    'local-build': {
      riskLevel: 'local',
      contextPolicy: 'bounded-with-related-files',
    },
    'find-cause': {
      riskLevel: 'investigation',
      contextPolicy: 'trace-then-bounded-context',
    },
    'shared-edit': {
      riskLevel: 'shared',
      contextPolicy: 'bounded-with-related-tests',
    },
    'map-impact': {
      riskLevel: 'wide',
      contextPolicy: 'impact-map-first',
    },
    'review-release': {
      riskLevel: 'release',
      contextPolicy: 'evidence-review-only',
    },
  };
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
  if (!executionMode || executionMode === 'informational') {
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

// --- Escalation (TASK-009) ------------------------------------------------------------------
// Consumes the repeatCount/rescueMode signal `advanceContinuationState` already computes and
// exposes it to model-tier selection. Escalation is a COST ladder (lite -> code -> smart),
// orthogonal to the vision capability lane (TASK-007): 'vision' must never appear in tierOrder
// and escalatedTier must never take the value 'vision'. Thresholds are read from
// orchestration.escalation (TASK-001); when config is absent or malformed, every threshold falls
// back to the literal `2` / `3` that shipped before this change, so an unconfigured project sees
// byte-identical behaviour.
const DEFAULT_ESCALATION_DEBUG_LOOP_THRESHOLD = 2;
const DEFAULT_ESCALATION_STUCK_RISK_THRESHOLD = 3;
const DEFAULT_ESCALATION_TIER_ORDER = ['lite', 'code', 'smart'];
const DEFAULT_ESCALATION_CAP = 'smart';

function resolveEscalationSettings(config = null) {
  const raw = config?.orchestration?.escalation;
  const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : true;
  const debugLoopThreshold = Number.isFinite(raw?.debugLoopThreshold) && raw.debugLoopThreshold > 0
    ? raw.debugLoopThreshold
    : DEFAULT_ESCALATION_DEBUG_LOOP_THRESHOLD;
  const stuckRiskThreshold = Number.isFinite(raw?.stuckRiskThreshold) && raw.stuckRiskThreshold > 0
    ? raw.stuckRiskThreshold
    : DEFAULT_ESCALATION_STUCK_RISK_THRESHOLD;
  const tierOrderCandidate = Array.isArray(raw?.tierOrder) && raw.tierOrder.length > 0
    && raw.tierOrder.every((tier) => typeof tier === 'string' && tier.trim())
    ? raw.tierOrder
    : DEFAULT_ESCALATION_TIER_ORDER;
  // 'vision' is a capability lane, never a cost rung — never let it into the escalation ladder.
  const tierOrder = tierOrderCandidate.includes('vision')
    ? DEFAULT_ESCALATION_TIER_ORDER
    : tierOrderCandidate;
  const cap = typeof raw?.cap === 'string' && tierOrder.includes(raw.cap)
    ? raw.cap
    : (tierOrder.includes(DEFAULT_ESCALATION_CAP) ? DEFAULT_ESCALATION_CAP : tierOrder[tierOrder.length - 1]);

  return {
    enabled, debugLoopThreshold, stuckRiskThreshold, tierOrder, cap,
  };
}

/**
 * Escalates exactly one rung above `modelTier` on `tierOrder`, capped at `cap`. Returns null when
 * escalation is disabled, `repeatCount` hasn't reached `debugLoopThreshold`, or `modelTier` isn't
 * on the cost ladder (e.g. no contract selected). Never returns 'vision'.
 * FR-005: when `riskEscalation.level === 'high'` the repeat-count threshold is treated as
 * satisfied (immediate one-rung escalation) and the effective cap rises to 'smart', overriding
 * the configured cap; the reason is prefixed `risk-floor:` so consumers can tell risk-driven
 * escalation from repeat-count escalation.
 */
function computeEscalation({
  modelTier = null,
  repeatCount = null,
  config = null,
  targetFile = null,
  riskEscalation = null,
} = {}) {
  if (!modelTier) {
    return null;
  }
  const settings = resolveEscalationSettings(config);
  const riskDriven = riskEscalation?.level === 'high';
  if (!settings.enabled || (!riskDriven && (!Number.isFinite(repeatCount) || repeatCount < settings.debugLoopThreshold))) {
    return null;
  }
  const currentIndex = settings.tierOrder.indexOf(modelTier);
  if (currentIndex === -1) {
    return null;
  }
  const capIndex = settings.tierOrder.indexOf(settings.cap);
  const smartIndex = settings.tierOrder.indexOf('smart');
  const effectiveCapIndex = riskDriven
    ? (smartIndex === -1 ? settings.tierOrder.length - 1 : smartIndex)
    : (capIndex === -1 ? settings.tierOrder.length - 1 : capIndex);
  const escalatedIndex = Math.min(currentIndex + 1, effectiveCapIndex);
  const escalatedTier = settings.tierOrder[escalatedIndex];

  return {
    escalatedTier,
    escalationReason: riskDriven
      ? `risk-floor: level=${riskEscalation.level} sources=${(riskEscalation.sources ?? []).join(',')} file=${targetFile ?? 'null'}`
      : `repeat-count=${repeatCount} threshold=${settings.debugLoopThreshold} file=${targetFile ?? 'null'}`,
  };
}

/** Attaches escalatedTier/escalationReason to routeSummary, additive alongside modelTier. */
export function applyEscalationToRouteSummary(routeSummary = null, { config = null, targetFile = null } = {}) {
  if (!routeSummary || typeof routeSummary !== 'object') {
    return routeSummary;
  }

  const escalation = computeEscalation({
    modelTier: routeSummary.executionContract?.modelTier ?? null,
    repeatCount: routeSummary.continuationState?.repeatCount ?? null,
    config,
    targetFile,
    riskEscalation: routeSummary.riskEscalation ?? null,
  });

  if (escalation) {
    routeSummary.escalatedTier = escalation.escalatedTier;
    routeSummary.escalationReason = escalation.escalationReason;
  } else {
    delete routeSummary.escalatedTier;
    delete routeSummary.escalationReason;
  }
  // Recomputed here (not only in buildRouteSummary) so the lane always reflects the final
  // tier after escalation, on every path that emits a route summary.
  routeSummary.tierLane = buildTierLane({
    modelTier: routeSummary.executionContract?.modelTier ?? null,
    escalatedTier: escalation?.escalatedTier ?? null,
  });

  return routeSummary;
}

// FR-005 (M01.4'): monotonic risk-evidence escalation. Sources are `risk-floor`
// (routeSummary.riskFloor.floor === 'high-risk') and `stuck-risk`
// (routeSummary.continuationState.stuckRisk === 'high' — read off the CURRENT
// summary, which finalizeTaskRoute has already advanced). Sources merge as the
// sorted union of current evidence and the persisted previous
// riskEscalation.sources, so replaying the same evidence is a no-op and the
// level can never decrease within a run (none < elevated < high). Stage 'off'
// returns null unconditionally — a mid-run stage flip drops the field entirely
// so the Stop gate sees nothing and the stage-off byte-identity contract holds.
// Per-source flags: routing.escalation.sources.<source>: false disables that
// source's current detection (absent = all sources on).
const RISK_ESCALATION_LEVELS = { none: 0, elevated: 1, high: 2 };

export function computeRiskEscalation({
  routeSummary = null,
  previousRouteSummary = null,
  config = null,
} = {}) {
  const stage = resolveRouteStage(config, 'escalation');
  if (stage === 'off') {
    return null;
  }
  const sourceFlags = config?.routing?.escalation?.sources ?? {};
  const isSourceEnabled = (source) => sourceFlags[source] !== false;
  const currentSources = [];
  if (isSourceEnabled('risk-floor') && routeSummary?.riskFloor?.floor === 'high-risk') {
    currentSources.push('risk-floor');
  }
  if (isSourceEnabled('stuck-risk') && routeSummary?.continuationState?.stuckRisk === 'high') {
    currentSources.push('stuck-risk');
  }
  const previous = previousRouteSummary?.riskEscalation ?? null;
  const sources = unique([...(previous?.sources ?? []), ...currentSources]).sort();
  const derivedLevel = sources.some((source) => source === 'risk-floor' || source === 'stuck-risk')
    ? 'high'
    : (sources.length > 0 ? 'elevated' : 'none');
  const previousLevel = RISK_ESCALATION_LEVELS[previous?.level] ?? 0;
  const level = RISK_ESCALATION_LEVELS[derivedLevel] >= previousLevel
    ? derivedLevel
    : previous.level;
  return { level, sources, stage };
}

// FR-005: buildRouteSummary runs before riskEscalation exists, so the
// `escalate=<level>(<sources>)` segment is appended here, where the merge
// happens. Any previously emitted segment is stripped first — replay on a
// rescued compacted summary must not double-append (idempotent).
function appendRiskEscalationSegment(routeSummary = null) {
  if (!routeSummary || typeof routeSummary.line !== 'string') {
    return routeSummary;
  }
  const baseLine = routeSummary.line.replace(/(?: \| )?escalate=\S+$/, '');
  const riskEscalation = routeSummary.riskEscalation;
  routeSummary.line = riskEscalation && riskEscalation.level !== 'none'
    ? `${baseLine} | escalate=${riskEscalation.level}(${(riskEscalation.sources ?? []).join(',')})`
    : baseLine;
  return routeSummary;
}

// WS-E tier-role wiring: a contract tier only takes effect when the executing session hands
// the work to an agent whose definition binds that tier — otherwise every session behaves as
// if it only had one model. `code` is the DEFAULT implementation lane, so a code-tier contract
// produces no instruction (inline execution on a code session is already correct, and silence
// keeps the hook flow smooth). Labels are stable tier roles (lite/code/smart), never provider
// or model identity. Vision never appears here — it is a capability lane, not a cost tier.
function buildTierLane({ modelTier = null, escalatedTier = null } = {}) {
  const tier = escalatedTier ?? modelTier;
  if (!tier || tier === 'vision') {
    return null;
  }
  return {
    tier,
    defaultLane: tier === 'code',
    instruction: tier === 'code'
      ? null
      : `Hand this task to an agent bound to the ${tier} tier instead of doing it inline, unless this session already runs on the ${tier} tier.`,
  };
}

function advanceContinuationState(continuationState = null, previousContinuationState = null, thresholds = null) {
  if (!continuationState || typeof continuationState !== 'object') {
    return continuationState;
  }

  const debugLoopThreshold = Number.isFinite(thresholds?.debugLoopThreshold)
    ? thresholds.debugLoopThreshold
    : DEFAULT_ESCALATION_DEBUG_LOOP_THRESHOLD;
  const stuckRiskThreshold = Number.isFinite(thresholds?.stuckRiskThreshold)
    ? thresholds.stuckRiskThreshold
    : DEFAULT_ESCALATION_STUCK_RISK_THRESHOLD;

  if (!continuationState.required) {
    return {
      ...continuationState,
      repeatCount: 0,
      stuckRisk: null,
      rescueMode: null,
      wideningBlocked: false,
      milestonePriority: null,
    };
  }

  const currentReasons = unique(continuationState.reasons ?? []);
  const previousReasons = unique(previousContinuationState?.reasons ?? []);
  const sameMilestone = Boolean(
    previousContinuationState?.required
    && continuationState.nextMilestone
    && previousContinuationState.nextMilestone === continuationState.nextMilestone
    && JSON.stringify(previousReasons) === JSON.stringify(currentReasons)
  );
  const repeatCount = sameMilestone
    ? Math.max(1, Number(previousContinuationState?.repeatCount ?? 1) + 1)
    : 1;
  const rescueMode = repeatCount >= debugLoopThreshold
    ? (
      currentReasons.includes('pending-bounded-context')
        ? 'finish-current-milestone-before-more-reading'
        : (
          currentReasons.includes('missing-write-evidence')
            ? 'finish-write-before-more-analysis'
            : 'finish-required-milestone-before-widening'
        )
    )
    : null;
  const stuckRisk = repeatCount >= stuckRiskThreshold
    ? 'high'
    : (repeatCount === debugLoopThreshold ? 'elevated' : null);
  const wideningBlocked = repeatCount >= debugLoopThreshold && Boolean(rescueMode);
  const nextMilestone = repeatCount >= debugLoopThreshold && currentReasons.includes('missing-write-evidence')
    ? 'finish-write-before-more-analysis'
    : (
      repeatCount >= debugLoopThreshold && currentReasons.includes('pending-bounded-context')
        ? 'finish-current-milestone-before-more-reading'
        : continuationState.nextMilestone
    );

  return {
    ...continuationState,
    nextMilestone,
    repeatCount,
    stuckRisk,
    rescueMode,
    wideningBlocked,
    milestonePriority: wideningBlocked ? 'execute-current-milestone' : 'normal',
  };
}

function applyRescueBiasToRouteSummary(routeSummary = null) {
  if (!routeSummary || typeof routeSummary !== 'object') {
    return routeSummary;
  }

  const continuationState = routeSummary.continuationState;
  if (
    continuationState?.repeatCount >= 2
    && continuationState?.wideningBlocked
    && (continuationState.reasons ?? []).includes('missing-write-evidence')
  ) {
    routeSummary.nextActionType = 'execute-current-milestone';
    routeSummary.nextActionCommand = null;
    routeSummary.helperHint = null;
  }

  return routeSummary;
}

function deriveExecutionPolicy({
  taskType = 'simple',
  mode = 'minimal',
  commands = [],
  fallbackCommands = [],
  reasons = [],
  context = {},
  autonomyLevel = 'balanced',
} = {}) {
  const relatedTests = context.relatedTests ?? [];
  const sharedAbstractions = context.sharedAbstractions ?? [];
  const docsOnly = mode === 'docs-only' || reasons.includes('docsOnly');
  const risky = taskType === 'non-trivial'
    || reasons.includes('riskySkillOrTask')
    || reasons.includes('highRiskFallback');
  const hasPrimaryCommands = commands.length > 0;
  const hasTargetedPrimaryCommands = mode === 'targeted-tests-first' && hasPrimaryCommands;
  const sharedScope = sharedAbstractions.length > 0;
  const noRelatedTests = relatedTests.length === 0;
  const broadOnlyPrimary = hasPrimaryCommands && !hasTargetedPrimaryCommands && noRelatedTests;
  const isConservative = autonomyLevel === 'conservative';
  const isFreeRun = autonomyLevel === 'free-run';
  const requiresHumanConfirmationForBroadOrRisky = !isFreeRun && risky && broadOnlyPrimary;
  const shouldAutoRunPrimaryCommands = hasPrimaryCommands && !docsOnly && !requiresHumanConfirmationForBroadOrRisky;
  const shouldEscalateToFallbacks = !docsOnly && fallbackCommands.length > 0 && (risky || sharedScope);
  const shouldAutoRunFallbacks = shouldEscalateToFallbacks && !requiresHumanConfirmationForBroadOrRisky && !isConservative;

  let policyMode = 'recommend-only';
  if (docsOnly) {
    policyMode = 'docs-light';
  } else if (hasTargetedPrimaryCommands && shouldEscalateToFallbacks) {
    policyMode = 'auto-run-targeted-then-fallback';
  } else if (hasTargetedPrimaryCommands) {
    policyMode = 'auto-run-targeted';
  } else if (requiresHumanConfirmationForBroadOrRisky) {
    policyMode = 'confirm-then-broad';
  } else if (shouldAutoRunPrimaryCommands) {
    policyMode = 'auto-run-primary';
  }

  return {
    policyMode,
    shouldAutoRunPrimaryCommands,
    shouldAutoRunTargetedVerification: hasTargetedPrimaryCommands && shouldAutoRunPrimaryCommands,
    shouldEscalateToFallbacks,
    shouldAutoRunFallbacks,
    requiresHumanConfirmationForBroadOrRisky,
    preferredOrder: [...commands, ...fallbackCommands],
    reasons: unique([
      ...reasons,
      sharedScope ? 'sharedScope' : null,
      noRelatedTests ? 'noRelatedTests' : null,
    ]),
  };
}

function deriveContextIntent({ promptText, commandText, targetFile, selectedIds }) {
  if (promptText.trim()) return promptText.trim();
  if (commandText.includes('triage.mjs')) return `debug ${commandText.trim()}`.trim();
  if (commandText.includes('query-index.mjs')) return `investigate ${commandText.trim()}`.trim();
  if (/\b(test|vitest|jest|playwright|cypress)\b/i.test(commandText)) {
    return targetFile ? `fix failing test around ${targetFile}` : 'fix failing test';
  }
  if (targetFile) {
    if (/^docs\//i.test(targetFile)) return `update docs for ${targetFile}`;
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
  const lower = buildNormalizedRouteSignalText(promptText, commandText);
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

// Must mirror src/index/taskRouting.js: the printed helper command is meant to be pasted
// into a shell, so arguments need POSIX single-quote escaping — JSON.stringify's double
// quotes leave $(...), backticks, and $VAR open to shell expansion.
function shellEscape(str) {
  if (typeof str !== 'string') return '';
  return "'" + str.replace(/'/g, "'\\''") + "'";
}

function buildHelperCommand({ commandNamespace = '.claude', scriptName, intent = '', targetFile = null, taskType = null }) {
  const parts = ['node', `${commandNamespace}/ukit/index/${scriptName}`];
  if (intent) parts.push(shellEscape(intent));
  if (targetFile) parts.push('--target', shellEscape(targetFile));
  if (taskType) parts.push('--type', taskType);
  return parts.join(' ');
}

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

function isSharedImpactFile(filePath) {
  const normalized = String(filePath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized) {
    return false;
  }
  return SHARED_IMPACT_PATTERNS.some((pattern) => pattern.test(normalized));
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
  if (items.length === 0) return null;
  const extraCount = Math.max((summary?.total ?? items.length) - items.length, 0);
  return `${label}=${items.join(',')}${extraCount > 0 ? `,+${extraCount}` : ''}`;
}

function compactHelperHint(command) {
  if (typeof command !== 'string' || !command.trim()) return null;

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

async function readPackageJson(rootDir) {
  try {
    const raw = await fs.readFile(path.join(rootDir, 'package.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function detectPackageManager({ fingerprintEntries = [], pkg = null } = {}) {
  const declaredPackageManager = getDeclaredPackageManager(pkg);
  if (declaredPackageManager) return declaredPackageManager;

  const existingFiles = new Set(
    fingerprintEntries
      .filter((entry) => entry && entry.mtimeMs !== null)
      .map((entry) => entry.filePath),
  );

  const checks = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
    ['package-lock.json', 'npm'],
  ];

  for (const [lockFile, pm] of checks) {
    if (existingFiles.has(lockFile)) {
      return pm;
    }
  }

  return 'npm';
}

async function readProjectVerificationFingerprint(rootDir) {
  const entries = [];
  let pkg = null;

  try {
    const packageJsonPath = path.join(rootDir, 'package.json');
    const [raw, stat] = await Promise.all([
      fs.readFile(packageJsonPath, 'utf8'),
      fs.stat(packageJsonPath),
    ]);
    pkg = JSON.parse(raw);
    entries.push({
      filePath: 'package.json',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  } catch {
    entries.push({
      filePath: 'package.json',
      size: null,
      mtimeMs: null,
    });
  }

  const trackedFiles = getDeclaredPackageManager(pkg)
    ? []
    : [
        'package-lock.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'bun.lockb',
        'bun.lock',
      ];

  for (const relativePath of trackedFiles) {
    const absolutePath = path.join(rootDir, relativePath);
    try {
      const stat = await fs.stat(absolutePath);
      entries.push({
        filePath: relativePath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      entries.push({
        filePath: relativePath,
        size: null,
        mtimeMs: null,
      });
    }
  }

  return {
    pkg,
    entries,
    fingerprint: JSON.stringify(entries),
  };
}

function getDeclaredPackageManager(pkg = null) {
  const declared = String(pkg?.packageManager ?? '').toLowerCase();
  if (declared.startsWith('pnpm')) return 'pnpm';
  if (declared.startsWith('yarn')) return 'yarn';
  if (declared.startsWith('bun')) return 'bun';
  if (declared.startsWith('npm')) return 'npm';
  return null;
}

function buildScriptCommand(packageManager, scriptName, args = []) {
  const filteredArgs = args.filter(Boolean);
  if (packageManager === 'npm') {
    if (scriptName === 'test') {
      return ['npm', 'test', filteredArgs.length > 0 ? '--' : '', ...filteredArgs].filter(Boolean).join(' ');
    }
    return ['npm', 'run', scriptName, filteredArgs.length > 0 ? '--' : '', ...filteredArgs].filter(Boolean).join(' ');
  }
  return [packageManager, scriptName, ...filteredArgs].join(' ');
}

function normalizeRelativeFile(rootDir, rawFilePath) {
  if (typeof rawFilePath !== 'string' || !rawFilePath.trim()) return null;

  const trimmed = rawFilePath.trim();
  if (path.isAbsolute(trimmed)) {
    const relative = path.relative(rootDir, trimmed);
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
      return relative.replaceAll('\\', '/');
    }
    // Absolute targets outside the project root are not routable repo files (src twin
    // returns null here) — emitting them pulled outlines of foreign files into context.
    return null;
  }

  return trimmed.replace(/^\.\/+/, '').replaceAll('\\', '/');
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

const DELEGATABLE_IMPLEMENTATION_SKILL_IDS = new Set([
  'delivery',
  'frontend',
  'frontend-vue',
  'backend-api',
  'postgres',
  'sql-optimization-patterns',
]);

function getRootDir(argv) {
  const value = readFlagValue(argv, '--root');
  return value ? path.resolve(value) : process.cwd();
}

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1]) return argv[exact + 1];
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}

function normalizeSessionId(value) {
  const normalized = value === undefined || value === null ? '' : String(value).trim();
  return normalized || null;
}

function hasRouteStateOwner(state) {
  return Boolean(normalizeSessionId(state?.sessionId));
}

function isRouteStateCompatible(state, sessionId) {
  const owner = normalizeSessionId(state?.sessionId);
  return Boolean(owner && sessionId && owner === sessionId);
}

function isFlagOrValue(argv, index) {
  const arg = argv[index];
  if (!arg.startsWith('--')) {
    const prev = argv[index - 1];
    return Boolean(prev && ['--root', '--target', '--type', '--tool-command', '--last-prompt', '--session-id', '--adapter'].includes(prev));
  }
  return true;
}

function inferAdapterFromInvocation(invocationPath) {
  if (invocationPath.includes('.codex/')) return 'codex';
  if (invocationPath.includes('.antigravity/')) return 'antigravity';
  return 'claude';
}

function buildResolveContextRequestKey({
  indexGeneratedAtMs = null,
  intent = '',
  targetFile = null,
  taskType = null,
} = {}) {
  return buildCompactMachineKey('resolve-v1', {
    indexGeneratedAtMs,
    intent: String(intent || '').trim(),
    targetFile: String(targetFile || '').trim(),
    taskType: String(taskType || '').trim(),
  });
}

function buildVerifyContextRequestKey({
  indexGeneratedAtMs = null,
  projectFingerprint = '',
  intent = '',
  targetFile = null,
  taskType = null,
} = {}) {
  return buildCompactMachineKey('verify-v1', {
    indexGeneratedAtMs,
    projectFingerprint,
    intent: String(intent || '').trim(),
    targetFile: String(targetFile || '').trim(),
    taskType: String(taskType || '').trim(),
  });
}

function buildRouteRequestKey({
  commandNamespace = '.claude',
  indexGeneratedAtMs = null,
  projectFingerprint = null,
  activeSkills = [],
  routingContext = {},
  previousContextSnapshot = null,
  recentOutputSnapshot = null,
} = {}) {
  return buildCompactMachineKey('route-v3', {
    commandNamespace,
    indexGeneratedAtMs,
    projectFingerprint,
    previousContextFingerprint: previousContextSnapshot?.fingerprint ?? null,
    recentOutputFingerprint: recentOutputSnapshot?.fingerprint ?? null,
    skillIds: activeSkills.map((item) => item.id),
    skillPaths: activeSkills.map((item) => item.path),
    skillContextModes: activeSkills.map((item) => item.contextMode ?? 'indexed'),
    promptText: routingContext.promptText ?? '',
    lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText ?? '',
    adapter: routingContext.adapter ?? 'claude',
    commandText: routingContext.commandText ?? '',
    targetFile: routingContext.targetFile ?? '',
    contextIntent: routingContext.contextIntent ?? '',
    taskType: routingContext.taskType ?? '',
    executionMode: routingContext.executionMode ?? '',
    visionLane: Boolean(routingContext.visionLane),
    visionReason: routingContext.visionReason ?? '',
  });
}

function buildRouteStateFingerprint(route = {}) {
  return buildCompactMachineKey('routefp-v3', buildStructuredRouteFingerprintPayload(route));
}

function buildStructuredRouteFingerprintPayload(route = {}) {
  const routeSummary = route.routeSummary ?? null;
  return {
    skills: (route.activeSkills ?? []).map((item) => item.id),
    adapter: route.routingContext?.adapter ?? null,
    taskType: route.routingContext?.taskType ?? null,
    previousContextLine: route.previousContext?.line ?? null,
    previousContextIds: unique(route.previousContext?.selectedIds ?? []),
    recentOutputLine: route.recentOutput?.line ?? null,
    policyMode: routeSummary?.policyMode ?? null,
    executionMode: routeSummary?.executionMode ?? null,
    approachRiskLevel: routeSummary?.approachSelector?.riskLevel ?? null,
    approachContextPolicy: routeSummary?.approachSelector?.contextPolicy ?? null,
    approachVerificationPolicy: routeSummary?.approachSelector?.verificationPolicy ?? null,
    approachCompletionRule: routeSummary?.approachSelector?.completionRule ?? null,
    continuationRequired: routeSummary?.continuationState?.required ?? null,
    continuationReasons: unique(routeSummary?.continuationState?.reasons ?? []),
    continuationMilestone: routeSummary?.continuationState?.nextMilestone ?? null,
    continuationRepeatCount: routeSummary?.continuationState?.repeatCount ?? null,
    continuationStuckRisk: routeSummary?.continuationState?.stuckRisk ?? null,
    continuationRescueMode: routeSummary?.continuationState?.rescueMode ?? null,
    delegateHint: routeSummary?.delegateHint ?? null,
    nextActionType: routeSummary?.nextActionType ?? null,
    nextActionCommand: routeSummary?.nextActionCommand ?? null,
    helperHint: routeSummary?.helperHint ?? null,
    completionRule: routeSummary?.executionContract?.completionRule ?? null,
    completionMissingEvidence: unique(routeSummary?.completionState?.missingEvidence ?? []),
    primaryCommands: unique(routeSummary?.primaryCommands ?? []),
    fallbackCommands: unique(routeSummary?.fallbackCommands ?? []),
    preferredOrder: unique(routeSummary?.preferredOrder ?? []),
  };
}

function buildCompactMachineKey(prefix, payload) {
  return `${prefix}:${stableMachineDigest(payload)}`;
}

function stableMachineDigest(payload) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
}

function reuseSharedRouteState({ previousState, requestKey }) {
  if (!previousState || previousState.requestKey !== requestKey) {
    return null;
  }

  if (!previousState.routeSummary || !Array.isArray(previousState.activeSkills)) {
    return null;
  }

  return previousState;
}

function createSharedRouteState({
  route,
  source = 'task-route',
  requestKey = null,
  sessionId = null,
}) {
  const helpers = compactHelpers({
    verificationRecommendation: route.verificationRecommendation ?? null,
    routeSummary: route.routeSummary ?? null,
  });

  return {
    ...(sessionId ? { sessionId } : {}),
    requestKey,
    fingerprint: buildRouteStateFingerprint(route),
    ts: Date.now(),
    source,
    activeSkills: compactActiveSkills(route.activeSkills ?? []),
    routingContext: compactRoutingContext(route.routingContext ?? {}),
    ...(route.previousContext ? { previousContext: compactPreviousContext(route.previousContext) } : {}),
    ...(route.recentOutput ? { recentOutput: compactRecentOutput(route.recentOutput) } : {}),
    ...(helpers ? { helpers } : {}),
    routeSummary: compactRouteSummary(route.routeSummary ?? null),
  };
}

function compactRouteCacheState(sharedState = {}) {
  if (!sharedState || typeof sharedState !== 'object') {
    return sharedState;
  }

  const compactState = { ...sharedState };
  delete compactState.source;
  delete compactState.ts;
  return compactState;
}

function compactActiveSkills(activeSkills = []) {
  return activeSkills.map((item) => ({
    id: item.id,
  }));
}

function compactRoutingContext(routingContext = {}) {
  return {
    adapter: routingContext.adapter ?? 'claude',
    lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText ?? '',
    taskType: routingContext.taskType ?? null,
    intentMode: routingContext.intentMode ?? null,
    executionMode: routingContext.executionMode ?? null,
  };
}

function compactHelpers({
  verificationRecommendation = null,
  routeSummary = null,
} = {}) {
  const verificationHelperHint = routeSummary?.helperHint
    ? null
    : compactHelperHint(verificationRecommendation?.helperCommand ?? null);

  if (!verificationHelperHint) {
    return null;
  }

  return {
    verificationHelperHint,
  };
}

function compactPreviousContext(previousContext = null) {
  if (!previousContext || typeof previousContext !== 'object') {
    return null;
  }

  const line = typeof previousContext.line === 'string' ? previousContext.line.trim() : '';
  if (!line) {
    return null;
  }

  return {
    line,
    selectedIds: unique(previousContext.selectedIds ?? []).slice(0, 3),
  };
}

function compactRecentOutput(recentOutput = null) {
  if (!recentOutput || typeof recentOutput !== 'object') {
    return null;
  }

  const line = typeof recentOutput.line === 'string' ? recentOutput.line.trim() : '';
  if (!line) {
    return null;
  }

  return {
    line,
  };
}

export function compactRouteSummary(routeSummary = null) {
  if (!routeSummary) {
    return null;
  }

  return {
    line: routeSummary.line ?? 'task=unknown',
    primaryCommands: unique(routeSummary.primaryCommands ?? []).slice(0, 2),
    fallbackCommands: unique(routeSummary.fallbackCommands ?? []).slice(0, 3),
    preferredOrder: unique(routeSummary.preferredOrder ?? []).slice(0, 5),
    policyMode: routeSummary.policyMode ?? null,
    executionMode: routeSummary.executionMode ?? null,
    executionScores: routeSummary.executionScores ?? null,
    approachSelector: routeSummary.approachSelector ?? null,
    executionContract: routeSummary.executionContract ?? null,
    completionState: routeSummary.completionState ?? null,
    continuationState: routeSummary.continuationState ?? null,
    delegateHint: routeSummary.delegateHint ?? null,
    // WS-E tier-role binding: consumers need the hand-off instruction, not just the raw tier.
    ...(routeSummary.tierLane ? { tierLane: routeSummary.tierLane } : {}),
    // WS-C target-aware evidence: the completion ledger reads these from the PERSISTED route
    // state — without this spread the CLI path never delivers them and the gate falls back
    // to legacy any-read behaviour.
    ...(Array.isArray(routeSummary.expectedSourceFiles) && routeSummary.expectedSourceFiles.length > 0 ? {
      expectedSourceFiles: routeSummary.expectedSourceFiles,
    } : {}),
    nextActionType: routeSummary.nextActionType ?? null,
    nextActionCommand: routeSummary.nextActionCommand ?? null,
    helperHint: routeSummary.helperHint ?? null,
    // M04.1 (TASK-007): the resumable-run pointer survives compaction so
    // reinject-context resumes from the same taskId/boundary. Conditional
    // spread — stage-off output stays byte-identical (no key when absent).
    ...(routeSummary.resumableRun ? { resumableRun: routeSummary.resumableRun } : {}),
    // v3 advisory blocks: survive compaction so printRouteState and cached/shared route
    // states still emit them. Null when the lane suppresses them — cheap either way.
    workflowPolicyName: routeSummary.workflowPolicyName ?? null,
    workflowPolicy: routeSummary.workflowPolicy ?? null,
    ...(routeSummary.workflowPolicy ? {
      workflowPolicySource: routeSummary.workflowPolicySource ?? 'builtin',
    } : {}),
    principleIndex: routeSummary.principleIndex ?? null,
    modelRolesBlock: routeSummary.modelRolesBlock ?? null,
    ...(routeSummary.escalatedTier ? {
      escalatedTier: routeSummary.escalatedTier,
      escalationReason: routeSummary.escalationReason ?? null,
    } : {}),
    // FR-005: riskEscalation is the Stop-gate carrier (FR-006) — it must survive
    // skill-router-state.json compaction. Conditional spread keeps stage-off
    // output byte-identical (no key emitted when the field is absent).
    ...(routeSummary.riskEscalation ? { riskEscalation: routeSummary.riskEscalation } : {}),
    // M07 (TASK-005): the decision-plane shadow receipt survives compaction so
    // persisted route state keeps the redacted outcome. Conditional spread —
    // stage-off output stays byte-identical (no key emitted when absent).
    ...(routeSummary.decisionPlane ? { decisionPlane: routeSummary.decisionPlane } : {}),
    // M01.1 compact whitelist (C01): grouped fields survive compaction minus verbose
    // evidence; absent entirely when the route schema stage is off.
    ...(compactResolvedRoute(routeSummary) ?? {}),
    ...(routeSummary.visionLane ? {
      visionLane: true,
      visionReason: routeSummary.visionReason ?? null,
      ...(routeSummary.visionModel ? { visionModel: routeSummary.visionModel } : {}),
      ...(routeSummary.visionAdvisory ? { visionAdvisory: routeSummary.visionAdvisory } : {}),
    } : {}),
  };
}

function shouldIncludePreviousContext({
  routingContext = {},
  useIndexedContext = true,
} = {}) {
  const taskType = String(routingContext?.taskType ?? '').trim();
  const hasExplicitTarget = Boolean(String(routingContext?.targetFile ?? '').trim());

  if (!hasExplicitTarget) {
    return true;
  }

  if (!useIndexedContext) {
    return true;
  }

  return taskType !== 'simple' && taskType !== 'trivial';
}

function shouldIncludeRecentOutput({
  activeSkills = [],
  routingContext = {},
  useIndexedContext = true,
} = {}) {
  const taskType = String(routingContext?.taskType ?? '').trim();
  const hasExplicitTarget = Boolean(String(routingContext?.targetFile ?? '').trim());
  const primarySkillId = String(activeSkills?.[0]?.id ?? '').trim();

  if (!useIndexedContext) {
    return false;
  }

  if (!hasExplicitTarget) {
    return true;
  }

  if (
    (taskType === 'simple' || taskType === 'trivial')
    && primarySkillId === 'testing-quality'
  ) {
    return false;
  }

  return true;
}

function buildRouteAuditEntry({ route = null, state = null } = {}) {
  const routingContext = route?.routingContext ?? state?.routingContext ?? {};
  const routeSummary = route?.routeSummary ?? state?.routeSummary ?? {};
  const candidateModes = Array.isArray(routeSummary?.approachSelector?.candidateModes)
    ? routeSummary.approachSelector.candidateModes
    : [];

  return {
    ts: Date.now(),
    source: state?.source ?? 'task-route',
    requestKey: state?.requestKey ?? null,
    adapter: routingContext.adapter ?? 'claude',
    promptFingerprint: stableMachineDigest({
      prompt: routingContext.lastExplicitUserPromptText ?? '',
      adapter: routingContext.adapter ?? 'claude',
    }),
    targetFile: route?.routingContext?.targetFile ?? null,
    taskType: routingContext.taskType ?? null,
    // BL-003: the ledger-visible join key — execution-ledger.mjs stamps
    // `routeFingerprint: routeState.fingerprint`, the same routefp-v3 digest
    // this state's `fingerprint` field carries.
    routeFingerprint: state?.fingerprint ?? null,
    // FR-202a (TASK-228): active-skill ids for phase-2 skill-accuracy roll-ups.
    // Telemetry only — deliberately excluded from dedupeKey/fingerprint inputs.
    skillIds: (route?.activeSkills ?? state?.activeSkills ?? [])
      .map((s) => (s && typeof s === 'object' ? s.id : s))
      .filter((id) => typeof id === 'string' && id)
      .slice(0, 8),
    executionMode: routeSummary.executionMode ?? null,
    competingMode: routeSummary?.approachSelector?.competingMode ?? null,
    competingScoreGap: routeSummary?.approachSelector?.competingScoreGap ?? null,
    candidateModes: candidateModes.slice(0, 3),
    nextActionType: routeSummary.nextActionType ?? null,
    nextMilestone: routeSummary?.continuationState?.nextMilestone ?? null,
    repeatCount: routeSummary?.continuationState?.repeatCount ?? null,
    rescueMode: routeSummary?.continuationState?.rescueMode ?? null,
    wideningBlocked: routeSummary?.continuationState?.wideningBlocked ?? null,
  };
}

// CX-8: the shared route-state/audit writes must obey the same protocol as the
// claude/omp writers (skill-router.sh + token-utils withFileLock): tmp+rename
// atomicity AND the owner-token `<file>.lock` serialization. The pre-fix bare
// fs.writeFile raced the locked writers — a torn skill-router-state.json parses
// as `{}` downstream and releases a premature Stop; the unlocked audit
// read-modify-write lost entries under concurrent routers.
export async function writeJsonAtomic(filePath, value) {
  // tmp+rename: readers see old-or-new, never a torn/half file.
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(value), 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
    throw error;
  }
}

// The state write is a pure overwrite, but it must still serialize under the
// owner-token lock so a codex writer cannot interleave with a locked claude/omp
// writer mid-flight. Fail-closed (CX-8): a busy lock skips the write — the next
// route recomputes and overwrites the whole document anyway, so a skipped
// overwrite loses nothing; an unlocked one can interleave with a live holder.
export async function persistSharedRouteState(filePath, state) {
  const result = await withAsyncLock(filePath, {}, () => writeJsonAtomic(filePath, state));
  if (!result.ok) {
    console.error(`route-task: skill-router-state lock ${result.reason} after ${result.waitedMs}ms — state write skipped (fail-closed)`);
  }
  return result;
}

// Ported from skill-router.sh entryDedupeKey — `|| null` (not `?? null`) so
// falsy fields like repeatCount: 0 produce the same digest in both engines and
// cross-engine dedupe of the shared route-audit.json cannot duplicate entries.
function routeAuditEntryDedupeKey(item) {
  return stableMachineDigest({
    requestKey: item?.requestKey || null,
    executionMode: item?.executionMode || null,
    nextActionType: item?.nextActionType || null,
    nextMilestone: item?.nextMilestone || null,
    repeatCount: item?.repeatCount || null,
    rescueMode: item?.rescueMode || null,
  });
}

// Merge order: the fresh entry first, then staged sidecar lines, then the
// existing file. A staged/existing row with the new entry's dedupe key is
// replaced by the fresh entry; every other key keeps its first occurrence.
function mergeRouteAuditEntries(staged, parsed, newEntry) {
  const dedupeKey = newEntry ? routeAuditEntryDedupeKey(newEntry) : null;
  const merged = [];
  const seen = new Set();
  for (const item of [newEntry, ...staged, ...(Array.isArray(parsed?.entries) ? parsed.entries : [])]) {
    if (!item || typeof item !== 'object') continue;
    const key = routeAuditEntryDedupeKey(item);
    if (dedupeKey && key === dedupeKey && item !== newEntry) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  // BL-004: rows past the 40-entry cap are spilled to
  // route-audit.segments.jsonl (append-only sidecar) instead of being dropped —
  // consumers read ring + segments with requestKey dedupe.
  return { entries: merged.slice(0, 40), evicted: merged.slice(40) };
}

function routeAuditSegmentsPath(filePath) {
  return path.join(path.dirname(filePath), 'route-audit.segments.jsonl');
}

async function spillRouteAuditEntries(filePath, evicted) {
  if (!evicted?.length) return;
  try {
    await fs.appendFile(
      routeAuditSegmentsPath(filePath),
      evicted.map((item) => JSON.stringify(item)).join('\n') + '\n',
    );
  } catch {
    // Spill write failure degrades to the pre-BL-004 drop — the audit merge
    // itself must never fail on telemetry sidecar I/O.
  }
}

function spillRouteAuditEntriesSync(filePath, evicted) {
  if (!evicted?.length) return;
  try {
    fsSync.appendFileSync(
      routeAuditSegmentsPath(filePath),
      evicted.map((item) => JSON.stringify(item)).join('\n') + '\n',
    );
  } catch {
    // same degrade posture as the async spill above
  }
}

function parseRouteAuditSidecar(raw) {
  const recovered = [];
  for (const line of String(raw || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line);
      if (item && typeof item === 'object') recovered.push(item);
    } catch {
      // skip unparseable sidecar lines
    }
  }
  return recovered;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to another user — still alive.
    return error?.code === 'EPERM';
  }
}

// Synchronous last-chance fold for the process-exit path: process.on('exit')
// handlers run without the event loop, so sync fs is legal here (fsSync alias).
// Bounded spin-retry on the mkdir lock so the LAST exiting process still folds
// staged entries after the previous holder releases. The sidecar is claimed by
// rename (atomic): appends in flight land on the claimed inode and are read,
// appends after the claim create a fresh sidecar for the next fold.
function foldRouteAuditSidecarSync(filePath) {
  const sidecarPath = `${filePath}.unlocked.jsonl`;
  const lockPath = `${filePath}.lock`;
  const deadline = Date.now() + 300;
  let held = false;
  while (!held && Date.now() < deadline) {
    try {
      fsSync.mkdirSync(lockPath);
      held = true;
    } catch (error) {
      if (!error || error.code !== 'EEXIST') return;
      try {
        const stat = fsSync.statSync(lockPath);
        let owner = null;
        try {
          owner = JSON.parse(fsSync.readFileSync(path.join(lockPath, 'owner'), 'utf8'));
        } catch {
          // unreadable owner — treated as no owner below
        }
        // An exit during our own async merge abandons our lock; reclaim it. A
        // live foreign owner stays protected; a dead/stale one is reclaimed.
        const ownInterruptedLock = owner?.pid === process.pid;
        if (ownInterruptedLock || Date.now() - stat.mtimeMs > 10000) {
          if (ownInterruptedLock || !owner || !isPidAlive(owner.pid)) {
            fsSync.rmSync(lockPath, { recursive: true, force: true });
            continue;
          }
        }
      } catch {
        // stat failed — fall through to the bounded spin
      }
      const until = Date.now() + 5;
      while (Date.now() < until) { /* bounded spin */ }
    }
  }
  if (!held) return;
  try {
    const claimedPath = `${sidecarPath}.claim-${process.pid}-${Date.now()}`;
    try {
      fsSync.renameSync(sidecarPath, claimedPath);
    } catch {
      return; // no staged sidecar — nothing to fold
    }
    let staged = [];
    try {
      staged = parseRouteAuditSidecar(fsSync.readFileSync(claimedPath, 'utf8'));
    } catch {
      // unreadable claim — treated as empty below
    }
    try {
      fsSync.rmSync(claimedPath, { force: true });
    } catch {
      // best-effort cleanup
    }
    if (!staged.length) return;
    let parsed = { entries: [] };
    try {
      parsed = JSON.parse(fsSync.readFileSync(filePath, 'utf8'));
    } catch {
      parsed = { entries: [] };
    }
    const { entries: folded, evicted } = mergeRouteAuditEntries(staged, parsed, null);
    spillRouteAuditEntriesSync(filePath, evicted);
    const tmpPath = `${filePath}.exitfold-${process.pid}`;
    fsSync.writeFileSync(tmpPath, JSON.stringify({ entries: folded }));
    fsSync.renameSync(tmpPath, filePath);
  } finally {
    try {
      fsSync.rmSync(lockPath, { recursive: true, force: true });
    } catch {
      // best-effort release
    }
  }
}

const armedRouteAuditFolds = new Set();

export async function appendRouteAuditEntry(filePath, entry) {
  if (!entry || typeof entry !== 'object') {
    return;
  }
  // The sandbox starts without .ukit/storage/cache. Create it before the
  // sidecar append and lock acquisition; otherwise both fail with ENOENT.
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  // The entry is STAGED to an append-only sidecar before the lock is attempted
  // (small appendFile is atomic — no read-modify-write, so no lost updates even
  // under full contention). Every lock holder folds all staged entries into
  // route-audit.json inside its merge; a synchronous last-chance fold is also
  // armed on process exit — whichever process exits last folds every staged
  // entry. The audit entry can never be silently dropped.
  const sidecarPath = `${filePath}.unlocked.jsonl`;
  try {
    await fs.appendFile(sidecarPath, `${JSON.stringify(entry)}\n`);
  } catch {
    // staging failed — still attempt the locked merge so the entry is not lost
  }
  if (!armedRouteAuditFolds.has(filePath)) {
    armedRouteAuditFolds.add(filePath);
    process.on('exit', () => foldRouteAuditSidecarSync(filePath));
  }

  const result = await withAsyncLock(filePath, {}, async () => {
    // Claim staged lines atomically inside the lock: rename detaches the inode,
    // so lines appended during the fold land in a fresh sidecar for the next
    // pass instead of being deleted unread.
    const claimedPath = `${sidecarPath}.claim-${process.pid}-${Date.now()}`;
    let claimed = false;
    try {
      await fs.rename(sidecarPath, claimedPath);
      claimed = true;
    } catch {
      // no sidecar — nothing staged
    }
    const sidecarEntries = claimed
      ? parseRouteAuditSidecar(await fs.readFile(claimedPath, 'utf8').catch(() => ''))
      : [];
    if (claimed) {
      try {
        await fs.rm(claimedPath, { force: true });
      } catch {
        // best-effort cleanup
      }
    }

    const parsed = await readJson(filePath, { entries: [] });
    const { entries: mergedEntries, evicted } = mergeRouteAuditEntries(sidecarEntries, parsed, entry);
    await spillRouteAuditEntries(filePath, evicted);
    await writeJsonAtomic(filePath, { entries: mergedEntries });
  });
  if (!result.ok) {
    // Fail-closed on the merge (CX-8): the entry stays staged in the sidecar —
    // the next locked merge or the exit fold picks it up.
    console.error(`route-task: route-audit lock ${result.reason} after ${result.waitedMs}ms — audit entry staged to the append-only sidecar`);
  }
  return result;
}

async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

// --- User-level .ukit layer (SPEC §5 FR-006/FR-009) -------------------------------
// Self-contained mirror of src/core/runtimeConfig.js merge semantics and
// src/core/userPlaybooks.js resolution — this file cannot import from src/.
const BLOCKED_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PROJECT_MANAGED_USER_KEYS = new Set(['version', 'agent']);
const warnedManagedUserKeys = new Set();

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Plain-object recursion; arrays and scalars are replaced wholesale. `override` wins.
function mergeConfigObjects(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override === undefined ? base : override;
  }
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (BLOCKED_MERGE_KEYS.has(key)) {
      continue;
    }
    const current = merged[key];
    if (isPlainObject(current) && isPlainObject(value)) {
      merged[key] = mergeConfigObjects(current, value);
      continue;
    }
    merged[key] = value;
  }
  return merged;
}

// `version`/`agent` are project-managed: a stale user file must not pin a project to
// an old version or a removed agent. Warn once per process per stripped key.
function stripProjectManagedKeys(userRaw) {
  if (!isPlainObject(userRaw)) {
    return userRaw;
  }
  const stripped = { ...userRaw };
  for (const key of PROJECT_MANAGED_USER_KEYS) {
    if (!(key in stripped)) {
      continue;
    }
    delete stripped[key];
    if (!warnedManagedUserKeys.has(key)) {
      warnedManagedUserKeys.add(key);
      console.warn(`[UKit] Ignoring project-managed key "${key}" in user-level config (~/.ukit/storage/config.json).`);
    }
  }
  return stripped;
}

// Raw merged view (pre-validation): user layer under the project layer, project wins
// every key. Missing or malformed files are skipped — never throws.
async function readMergedConfig(rootDir) {
  const projectRaw = await readJson(path.join(rootDir, '.ukit', 'storage', 'config.json'), null);
  const userRaw = await readJson(path.join(os.homedir(), '.ukit', 'storage', 'config.json'), null);
  return mergeConfigObjects(stripProjectManagedKeys(userRaw) ?? {}, projectRaw ?? {});
}

// Playbook file format (SPEC FR-009): optional `---` frontmatter then the markdown
// body. Returns the trimmed body, or null when the file is missing, malformed, or
// carries no usable body (caller falls through to the next precedence level).
async function readPlaybookBody(filePath) {
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
  let body = raw;
  if (raw.startsWith('---\n')) {
    // In `---\n---` the closing fence's leading \n is the newline that terminates the
    // opening fence; `---x` is not a closing fence.
    const fenceIndex = raw.indexOf('\n---', 3);
    if (fenceIndex === -1) {
      console.warn(`[UKit] Warning: skipping malformed playbook ${filePath}`);
      return null;
    }
    const after = raw.slice(fenceIndex + 4);
    if (after.length > 0 && !after.startsWith('\n')) {
      console.warn(`[UKit] Warning: skipping malformed playbook ${filePath}`);
      return null;
    }
    body = after.replace(/^\n/, '');
  }
  const trimmed = body.trim();
  if (trimmed === '') {
    console.warn(`[UKit] Warning: skipping malformed playbook ${filePath}`);
    return null;
  }
  return trimmed;
}

function isSafePlaybookName(policyName) {
  return (
    typeof policyName === 'string'
    && policyName !== ''
    && !policyName.includes('/')
    && !policyName.includes('\\')
    && !policyName.includes('..')
  );
}

// Resolves a workflow policy through the playbook layer: project playbook > user
// playbook > builtin table. Returns { body, source } or null when nothing matches.
async function resolveWorkflowPolicy(policyName, { projectRoot } = {}) {
  if (!isSafePlaybookName(policyName)) {
    return null;
  }
  for (const [dir, source] of [
    [projectRoot ? path.join(projectRoot, '.ukit', 'playbooks') : null, 'project'],
    [path.join(os.homedir(), '.ukit', 'playbooks'), 'user'],
  ]) {
    if (dir === null) {
      continue;
    }
    const body = await readPlaybookBody(path.join(dir, `${policyName}.md`));
    if (body !== null) {
      return { body, source };
    }
  }
  const builtinBody = WORKFLOW_POLICIES[policyName];
  if (typeof builtinBody === 'string' && builtinBody !== '') {
    return { body: builtinBody, source: 'builtin' };
  }
  return null;
}

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  return normalize(text)
    .split(/\s+/)
    .filter((token) => token && !STOPWORDS.has(token) && token.length > 1);
}

function getMemoryTimestamp(item) {
  return item.content?.updatedAt
    ?? item.content?.endedAt
    ?? item.content?.startedAt
    ?? 0;
}

function buildMemorySegments(item) {
  const content = item.content ?? {};
  if (item.type === 'record') {
    return [
      { text: content.recordType, weight: 1 },
      { text: content.text, weight: 3 },
    ];
  }

  if (item.type === 'project') {
    return [
      { text: content.name, weight: 2 },
      { text: content.architecture, weight: 3 },
      { text: (content.techStack ?? []).join(' '), weight: 2 },
      { text: (content.activeRules ?? []).join(' '), weight: 2 },
      { text: (content.decisions ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 7 },
    ];
  }

  if (item.type === 'session') {
    return [
      { text: content.taskDescription, weight: 4 },
      { text: content.outcome, weight: 1 },
      { text: (content.keyActions ?? []).join(' '), weight: 3 },
      { text: (content.nextSteps ?? []).join(' '), weight: 2 },
      { text: (content.filesChanged ?? []).join(' '), weight: 1 },
      { text: (content.decisionsMade ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 4 },
    ];
  }

  return [
    { text: JSON.stringify(content.preferences ?? {}), weight: 1 },
    { text: (content.rules ?? []).join(' '), weight: 2 },
  ];
}

function scoreMemoryItem(item, queryTokens) {
  if (queryTokens.length === 0) {
    return 0;
  }

  let score = 0;
  for (const segment of buildMemorySegments(item)) {
    const segmentTokens = new Set(tokenize(segment.text));
    for (const token of queryTokens) {
      if (segmentTokens.has(token)) {
        score += segment.weight;
      }
    }
  }

  if (score === 0) {
    return 0;
  }

  const recencyBonus = getMemoryTimestamp(item) > 0 ? Math.min(1, getMemoryTimestamp(item) / Date.now()) : 0;
  return score + recencyBonus;
}

async function readDirectoryJsonItems(dirPath) {
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) {
      continue;
    }

    const fullPath = path.join(dirPath, entry.name);
    const content = await readJson(fullPath, null);
    if (content && typeof content === 'object') {
      items.push({
        fileName: entry.name,
        filePath: fullPath,
        content,
      });
    }
  }

  return items.sort((left, right) => left.fileName.localeCompare(right.fileName));
}

// M01-05: project identity is owned by memory-policy.mjs (read-only mirror —
// never mints, never writes). Legacy project/session items are keyed by the
// display name, so binding also accepts the alias names (pkg name, basename).
async function resolveRouteProjectBinding(rootDir) {
  const identity = await resolveProjectIdentityMirror(rootDir).catch(() => null);
  const names = new Set();
  const base = path.basename(rootDir);
  if (base) names.add(base);
  const pkg = await readJson(path.join(rootDir, 'package.json'), null);
  if (typeof pkg?.name === 'string' && pkg.name.trim()) {
    names.add(pkg.name.trim());
  }
  return {
    projectId: identity?.projectId ?? null,
    ambiguous: identity?.ambiguous === true,
    // Registry-attested aliases only (never raw pkg name) — migrated v1
    // records carry the legacy name as project_id.
    aliases: Array.isArray(identity?.aliases) ? identity.aliases : [],
    names,
  };
}

function matchesProjectBinding(item, binding) {
  const boundId = item.type === 'project' ? item.content?.id : item.content?.projectId;
  if (boundId == null) return false;
  if (binding.projectId != null && boundId === binding.projectId) return true;
  return binding.names.has(boundId);
}

// v2/legacy dedup (M01-05): a record carrying meta.legacyId is the same
// logical item as `session:<legacyId>`/`project:<legacyId>`; a record whose
// project_id equals a legacy project item's id is that project's twin. The
// legacy item wins — it carries the richer structured summary.
function recordLegacyKey(item) {
  const record = item.record;
  if (!record) return null;
  const legacyId = record.meta?.legacyId;
  if (typeof legacyId === 'string' && legacyId) {
    return `session:${legacyId}`;
  }
  if (typeof record.project_id === 'string' && record.project_id) {
    return `project:${record.project_id}`;
  }
  return null;
}

async function listMemoryItems(rootDir, { config, projectId } = {}) {
  const runtimeRoot = path.join(rootDir, '.ukit', 'storage', 'memory');
  const userMemory = (await readJson(path.join(runtimeRoot, 'user.json'), null)) ?? { preferences: {}, rules: [] };
  const projectMemories = await readDirectoryJsonItems(path.join(runtimeRoot, 'projects'));
  const sessionMemories = await readDirectoryJsonItems(path.join(runtimeRoot, 'sessions'));
  const recordMemories = await listMemoryV2RecordItems(runtimeRoot, { config, projectId });

  return [
    {
      id: 'user:user',
      type: 'user',
      content: userMemory,
    },
    ...projectMemories.map((item) => ({
      id: `project:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'project',
      content: item.content,
    })),
    ...sessionMemories.map((item) => ({
      id: `session:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'session',
      content: item.content,
    })),
    ...recordMemories,
  ];
}

const MEMORY_V2_RECORD_POOL_LIMIT = 20;

// v2 lane (SI-101): approved records live in a single records.json document.
// Missing/malformed store → [] (same never-throw discipline as
// readDirectoryJsonItems). Candidates: status 'active' AND (valid_until == null
// OR valid_until > now), capped at 20 newest by created_at.
// M06 rollout flag (FR-005): eligibility stage 'off' (incl. killSwitch or an
// unlisted canary project) suppresses v2 record items entirely — identical
// verdict to src/core/memory/memoryFlags.js via memory-flags.mjs.
// Accepts either a memory-runtime root or a projectRoot string (tests).
export async function listMemoryV2RecordItems(runtimeRootOrProjectRoot, { config, projectId } = {}) {
  const runtimeRoot = typeof runtimeRootOrProjectRoot === 'string'
    && !runtimeRootOrProjectRoot.endsWith(path.join('.ukit', 'storage', 'memory'))
    ? path.join(runtimeRootOrProjectRoot, '.ukit', 'storage', 'memory')
    : runtimeRootOrProjectRoot;
  if (resolveMemoryStage(config, 'eligibility', { projectId }) === 'off') {
    return [];
  }
  const doc = await readJson(path.join(runtimeRoot, 'v2', 'records.json'), null);
  const records = Array.isArray(doc?.records) ? doc.records : [];
  const now = Date.now();

  return records
    .filter((record) => record && typeof record === 'object')
    .filter((record) => record.status === 'active')
    .filter((record) => record.valid_until == null || record.valid_until > now)
    .sort((left, right) => (right.created_at ?? 0) - (left.created_at ?? 0))
    .slice(0, MEMORY_V2_RECORD_POOL_LIMIT)
    .map((record) => ({
      id: `record:${record.id}`,
      type: 'record',
      // Raw record retained for memory-policy eligible() (M01-05).
      record,
      content: {
        recordType: record.type,
        text: record.text,
        projectId: record.project_id,
        updatedAt: record.created_at,
      },
    }));
}

// M05-01 (FR-008): record snippets carry a freshness label — ' [stale]' or
// ' [unknown]' — resolved via memory-freshness.mjs for the ≤2 rendered items
// only. `unknown` is rendered only when the record carries evidence that
// failed verification; no-evidence records stay unlabeled (token cost).
function buildPreviousContextSnippet(item, freshness = null) {
  const content = item.content ?? {};
  if (item.type === 'record') {
    const text = String(content.text ?? '').trim();
    const truncated = text.length > 120 ? `${text.slice(0, 117)}...` : text;
    const label = freshness?.state === 'stale'
      ? ' [stale]'
      : freshness?.state === 'unknown' && Array.isArray(item.record?.evidence) && item.record.evidence.length > 0
        ? ' [unknown]'
        : '';
    return `[${content.recordType ?? 'record'}] ${truncated}${label}`;
  }

  if (item.type === 'project') {
    const decisions = compactPhraseList((content.decisions ?? []).map((decision) => decision.what), { limit: 1 });
    const rules = compactPhraseList(content.activeRules ?? [], { limit: 1 });
    return `[project] ${content.name ?? content.id ?? 'project'} — decisions: ${decisions || 'n/a'}${rules ? ` — rules: ${rules}` : ''}`;
  }

  if (item.type === 'session') {
    const actions = compactPhraseList(content.keyActions ?? [], { limit: 1 });
    const nextSteps = compactPhraseList(content.nextSteps ?? [], { limit: 1 });
    return `[session] ${content.taskDescription ?? item.id} — outcome: ${content.outcome ?? 'unknown'}${actions ? ` — actions: ${actions}` : ''}${nextSteps ? ` — next: ${nextSteps}` : ''}`;
  }

  const rules = compactPhraseList(content.rules ?? [], { limit: 1 });
  return `[user] rules: ${rules || 'n/a'}`;
}

function compactPhraseList(values, { limit = 1, fallback = 'n/a' } = {}) {
  const normalized = unique(
    (values ?? [])
      .map((value) => String(value ?? '').trim())
      .filter(Boolean),
  );

  if (normalized.length === 0) {
    return fallback;
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join('; ')} (+${remaining} more)`
    : shown.join('; ');
}

async function buildPreviousContextSnapshot({ rootDir = process.cwd(), routingContext = {} } = {}) {
  const taskQuery = String(
    routingContext?.lastExplicitUserPromptText
    || routingContext?.promptText
    || routingContext?.targetFile
    || ''
  ).trim();
  if (!taskQuery) {
    return null;
  }

  const binding = await resolveRouteProjectBinding(rootDir);
  // M06 rollout flag (FR-005): the merged config gates the v2 record lane —
  // 'off'/killSwitch suppresses v2 memory lines identically on all engines.
  // Shipped defaults are applied first so an absent memoryV2 block keeps the
  // lane live (mirrors loadRuntimeConfig's default merge in src/).
  const rawConfig = await readMergedConfig(rootDir);
  const memoryConfig = {
    ...rawConfig,
    memoryV2: {
      eligibility: { stage: 'default' },
      writer: { stage: 'default' },
      index: { stage: 'default' },
      decision: { stage: 'off' },
      canaryProjects: [],
      killSwitch: false,
      ...(rawConfig?.memoryV2 && typeof rawConfig.memoryV2 === 'object' ? rawConfig.memoryV2 : {}),
    },
  };
  const items = await listMemoryItems(rootDir, { config: memoryConfig, projectId: binding.projectId });
  const queryTokens = tokenize(taskQuery);
  // v2/legacy dedup: collect the legacy-lane ids first, then drop any record
  // whose logical twin (meta.legacyId → session:<id>, project_id →
  // project:<id>) is present — the legacy item carries the richer summary.
  const legacyIds = new Set(
    items.filter((item) => item.type !== 'record').map((item) => item.id),
  );
  const eligibleCtx = { projectId: binding.projectId, projectAliases: binding.aliases, includeUser: false };
  const rankedItems = items
    .filter((item) => item.type !== 'user')
    .filter((item) => {
      if (item.type === 'record') {
        // Policy-owned eligibility (M01-05): repo-bound records require
        // project_id === resolved id; null project_id denied by default.
        if (!memoryRecordEligible(item.record, eligibleCtx).ok) return false;
        const legacyKey = recordLegacyKey(item);
        return !(legacyKey && legacyIds.has(legacyKey));
      }
      if (item.type === 'project' || item.type === 'session') {
        return matchesProjectBinding(item, binding);
      }
      return true;
    })
    .map((item) => ({
      item,
      score: scoreMemoryItem(item, queryTokens),
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => (
      right.score - left.score
      || getMemoryTimestamp(right.item) - getMemoryTimestamp(left.item)
    ))
    .slice(0, 2)
    .map((entry) => entry.item);

  if (rankedItems.length === 0) {
    return null;
  }

  // Freshness is resolved post-limit only — the ≤2 rendered items, never the
  // pool. Resolver errors degrade to `unknown` and never break routing.
  const freshnessById = new Map();
  await Promise.all(rankedItems.map(async (item) => {
    if (item.type !== 'record') return;
    try {
      freshnessById.set(item.id, await resolveRecordFreshness(item.record, { projectRoot: rootDir }));
    } catch { /* absent → unlabeled */ }
  }));

  return {
    line: rankedItems.map((item) => buildPreviousContextSnippet(item, freshnessById.get(item.id))).join(' | '),
    selectedIds: rankedItems.map((item) => item.id),
    fingerprint: buildCompactMachineKey('route-memory-v2', {
      taskQuery: normalize(taskQuery),
      projectId: binding.projectId,
      policyVersion: MEMORY_POLICY_VERSION,
      items: rankedItems.map((item) => ({
        id: item.id,
        timestamp: getMemoryTimestamp(item),
      })),
    }),
  };
}

async function buildRecentOutputSnapshot({ rootDir = process.cwd() } = {}) {
  const outputHistoryPath = path.join(rootDir, '.ukit', 'storage', 'cache', 'output-history.json');
  const outputHistory = await readJson(outputHistoryPath, { entries: [] });
  const entries = Array.isArray(outputHistory?.entries) ? outputHistory.entries : [];
  const freshEntries = entries
    .filter((entry) => (
      typeof entry?.timestamp === 'number'
      && (Date.now() - entry.timestamp) <= (30 * 60 * 1000)
      && typeof entry?.summary === 'string'
      && entry.summary.trim()
    ))
    .sort((left, right) => Number(right?.timestamp || 0) - Number(left?.timestamp || 0));
  const entry = freshEntries[0];
  if (!entry) {
    return null;
  }

  return {
    line: compactInlineSummary(entry.summary),
    fingerprint: buildCompactMachineKey('route-output-v1', {
      command: String(entry.command || ''),
      summary: String(entry.summary || ''),
      timestamp: entry.timestamp,
      savedTokens: Number.isFinite(entry.savedTokens) ? entry.savedTokens : null,
    }),
  };
}

function compactInlineSummary(summary, { maxSegments = INLINE_SUMMARY_MAX_SEGMENTS } = {}) {
  const lines = unique(
    String(summary || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  if (lines.length === 0) {
    return '';
  }

  if (lines.length <= maxSegments) {
    return lines.join(' | ');
  }

  const firstLine = lines[0];
  const middleLines = lines.slice(1, -1);
  const selectedMiddle = [];

  for (const line of middleLines) {
    if (selectedMiddle.length >= Math.max(0, maxSegments - 2)) {
      break;
    }
    if (!INLINE_SUMMARY_SIGNAL_PATTERNS.some((pattern) => pattern.test(line))) {
      continue;
    }
    if (!selectedMiddle.includes(line)) {
      selectedMiddle.push(line);
    }
  }

  for (const line of middleLines) {
    if (selectedMiddle.length >= Math.max(0, maxSegments - 2)) {
      break;
    }
    if (!selectedMiddle.includes(line)) {
      selectedMiddle.push(line);
    }
  }

  const tailLine = selectInlineSummaryTail(lines);
  const selected = unique([firstLine, ...selectedMiddle, tailLine]).slice(0, maxSegments);
  const remaining = Math.max(0, lines.length - selected.length);
  return remaining > 0
    ? `${selected.join(' | ')} | +${remaining} more`
    : selected.join(' | ');
}

function selectInlineSummaryTail(lines = []) {
  for (const pattern of INLINE_SUMMARY_TAIL_PATTERNS) {
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      if (pattern.test(lines[index])) {
        return lines[index];
      }
    }
  }

  return lines[lines.length - 1] ?? '';
}

// TASK-030: run the CLI flow only on a direct `node route-task.mjs` invocation. Library
// importers (tests, future callers of routeTask) get the exports without main()'s
// argv-driven side effects.
function isDirectCliInvocation() {
  const entry = process.argv?.[1];
  if (!entry) {
    return false;
  }
  try {
    if (import.meta.url === pathToFileURL(entry).href) {
      return true;
    }
    return import.meta.url === pathToFileURL(fsSync.realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isDirectCliInvocation()) {
  main().catch((error) => {
    console.error(`route-task: ${error?.message ?? error}`);
    process.exitCode = 1;
  });
}
