import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildRuntimePaths } from './runtimePaths.js';
import { parseHostJson } from './fileOps.js';
import { buildUserPaths } from './userPaths.js';
import { loadShippedCompactBudget } from './compact/contextBudget.js';
import { buildConfigContracts } from './executionContracts.js';
import { mergeTunedOverlay } from '../learning/tunedOverlay.js';
import { withoutShippedPins } from '../../template_project/.claude/ukit/runtime/context-capacity.mjs';
import { resolveDirectorBinding } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

const require = createRequire(import.meta.url);
const { version: PACKAGE_VERSION } = require('../../package.json');

// legacy: 'antigravity' stays valid — Antigravity adapter removed in v2.2.0, but an existing
// config.json naming it must not become invalid. 'opencode' is NOT kept valid here: the
// OpenCode lane was removed this cycle, so stale 'opencode' values are normalized away
// (strip + console.warn) in normalizeLegacyOpencodeEntries instead of hard-failing.
const VALID_AGENTS = new Set(['claude-code', 'codex', 'antigravity', 'omp']);

// Reserved permission modes for orchestration.permissionMode (single source of truth).
// 'unattended' is the only mode implemented this cycle; interactive/safe-auto are reserved.
export const VALID_PERMISSION_MODES = new Set(['interactive', 'safe-auto', 'unattended']);

// --- modelRoles (SPEC-model-roles, v3 mechanic #4) -------------------------------------
// Role labels name WHAT the model is for, not which tier it is. Values are cost-tier
// names ('lite'|'code'|'smart'|'vision') or 'inherit-parent' — never raw provider model
// IDs; the host adapter resolves tier→actual model. Arrays = panels (one agent per
// entry; list length sets the panel count). omp's .omp/config.yml modelRoles resolves
// @smol/@default/@slow to the same tiers (smol↔lite, default↔code, slow↔smart).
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
  if (!isPlainObject(configured)) {
    warnings.push('modelRoles must be an object; using defaults.');
    return { roles: resolved, warnings };
  }
  for (const [role, value] of Object.entries(configured)) {
    if (!Object.hasOwn(DEFAULT_MODEL_ROLES, role)) {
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

// Director = primary decision/integration owner. Engine is one of the supported host
// adapters (claude-code default; codex and omp stay legitimate); model null = host default.
export const DIRECTOR_ENGINES = new Set(['claude-code', 'codex', 'omp']);
export const DEFAULT_DIRECTOR = Object.freeze({ engine: 'claude-code', model: null });

// One resolver: status, doctor and the dispatch hooks read the Director through the same shipped function.
export { resolveDirectorBinding as resolveDirector };

const BLOCKED_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mergeObjects(base, override) {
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
      merged[key] = mergeObjects(current, value);
      continue;
    }

    merged[key] = value;
  }

  return merged;
}

// User-level layer (SPEC §5 FR-005): ~/.ukit/storage/config.json merges between the
// built-in defaults and the project config — project wins every key. `version` and
// `agent` are project-managed: a stale user file must not pin a project to an old
// version or a removed agent, so they are stripped (warn once per process per key).
const PROJECT_MANAGED_USER_KEYS = new Set(['version', 'agent']);
const warnedManagedUserKeys = new Set();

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
  // Every user file is seeded with compact numbers of an old version. Merged in, they would pass for numbers of the project.
  // The window is the project's alone: the hooks read it there, and install writes one into every project, so a window
  // from here would hold for a single install.
  if (isPlainObject(stripped.compact)) {
    stripped.compact = withoutShippedPins(stripped.compact);
    delete stripped.compact.contextWindowTokens;
  }
  return stripped;
}

async function readUserConfig(homeDir) {
  const userPaths = buildUserPaths(homeDir === undefined ? {} : { homeDir });
  try {
    const raw = await fs.readFile(userPaths.configPath, 'utf8');
    return { exists: true, rawConfig: parseHostJson(raw), parseError: null };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { exists: false, rawConfig: null, parseError: null };
    }
    // parseError also covers non-ENOENT read failures (e.g. EACCES) — the user
    // layer is ignored either way.
    return { exists: true, rawConfig: null, parseError: error?.message ?? String(error) };
  }
}

/** compact.contextWindowTokens as written in the user's own config.json, or null. It is not used; install and doctor say so. */
export async function readUserWindow(homeDir) {
  return (await readUserConfig(homeDir)).rawConfig?.compact?.contextWindowTokens ?? null;
}

// Raw merged view (pre-validation) for consumers that only need key values — the
// router reads routing.* through this without pulling warn/validate semantics into
// the hot path. Returns {} when neither layer exists or both are unreadable.
export async function readMergedRuntimeConfig(projectRoot, { homeDir } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  let projectRaw = null;
  try {
    projectRaw = parseHostJson(await fs.readFile(runtimePaths.configPath, 'utf8'));
  } catch {
    projectRaw = null;
  }
  const user = await readUserConfig(homeDir);
  const userLayer = user.parseError ? null : stripProjectManagedKeys(user.rawConfig);
  return mergeObjects(userLayer ?? {}, projectRaw ?? {});
}

function pushBooleanError(errors, value, label) {
  if (typeof value !== 'boolean') {
    errors.push(`${label} must be boolean.`);
  }
}

function pushPositiveNumberError(errors, value, label) {
  if (typeof value !== 'number' || Number.isNaN(value) || value <= 0) {
    errors.push(`${label} must be a positive number.`);
  }
}

// V5-05 runtime fallback (mission/route-fallback.mjs): orchestration.routeFallback = { unavailable: {<tier>: <reason>|false},
// prohibited: [<tier|model id|omp role>], substitute: {<tier>: <tier>} }. Route classes must be known worker tiers, reasons one of
// the distinct unavailable reasons, and every prohibited entry must reference a configured tier, model id or omp role, so a
// typo can never silently leave a route the owner meant to forbid eligible.
export const ROUTE_UNAVAILABLE_REASONS = new Set(['capacity', 'quota', 'missing-model', 'permission-denied', 'unavailable']);
function validateRouteFallback(errors, orchestration) {
  const rf = orchestration.routeFallback;
  if (rf === undefined) return;
  if (!isPlainObject(rf)) { errors.push('orchestration.routeFallback must be an object.'); return; }
  const tiersCfg = isPlainObject(orchestration.modelTiers) ? orchestration.modelTiers : {};
  const order = Array.isArray(orchestration.escalation?.tierOrder) && orchestration.escalation.tierOrder.length
    ? orchestration.escalation.tierOrder : ['lite', 'code', 'smart'];
  const tiers = new Set(order.filter((t) => typeof t === 'string'));
  const refs = new Set(tiers);
  for (const t of tiers) {
    const m = isPlainObject(tiersCfg[t]) ? tiersCfg[t] : {};
    for (const k of ['claudeModel', 'genericModel', 'ompRole']) if (typeof m[k] === 'string' && m[k]) refs.add(m[k]);
  }
  const tierList = [...tiers].join('/');
  if (rf.unavailable !== undefined) {
    if (!isPlainObject(rf.unavailable)) errors.push('orchestration.routeFallback.unavailable must be an object of tier -> reason.');
    else for (const [tier, reason] of Object.entries(rf.unavailable)) {
      if (!tiers.has(tier)) errors.push(`orchestration.routeFallback.unavailable.${tier} is not a worker tier (${tierList}).`);
      else if (typeof reason !== 'boolean' && !ROUTE_UNAVAILABLE_REASONS.has(reason)) errors.push(`orchestration.routeFallback.unavailable.${tier} must be false or one of: ${[...ROUTE_UNAVAILABLE_REASONS].join(', ')}.`);
    }
  }
  if (rf.prohibited !== undefined) {
    if (!Array.isArray(rf.prohibited)) errors.push('orchestration.routeFallback.prohibited must be an array of tier names, model ids or omp roles.');
    else for (const p of rf.prohibited) {
      if (typeof p !== 'string' || !refs.has(p)) errors.push(`orchestration.routeFallback.prohibited entry ${JSON.stringify(p)} does not reference a configured tier, model id or omp role.`);
    }
  }
  if (rf.substitute !== undefined) {
    if (!isPlainObject(rf.substitute)) errors.push('orchestration.routeFallback.substitute must be an object of tier -> tier.');
    else for (const [from, to] of Object.entries(rf.substitute)) {
      if (!tiers.has(from) || !tiers.has(to) || from === to) errors.push(`orchestration.routeFallback.substitute.${from} must map a worker tier to a different worker tier (${tierList}).`);
    }
  }
}

// Worker lane bindings (V5-05): a lite/code/smart entry that is not an object, or a lane model that is not a non-empty
// string, would silently drop that lane from model classification and dispatch, so it is rejected before any dispatch.
// The same model on several tiers stays valid (a project with one available model pins every lane to it).
function validateModelTiers(errors, modelTiers) {
  if (modelTiers === undefined) return;
  if (!isPlainObject(modelTiers)) { errors.push('orchestration.modelTiers must be an object.'); return; }
  for (const tier of ['lite', 'code', 'smart']) {
    const entry = modelTiers[tier];
    if (entry === undefined) continue;
    if (!isPlainObject(entry)) { errors.push(`orchestration.modelTiers.${tier} must be an object with claudeModel, genericModel and ompRole.`); continue; }
    for (const key of ['claudeModel', 'genericModel', 'ompRole']) {
      if (entry[key] !== undefined && (typeof entry[key] !== 'string' || entry[key].trim() === '')) errors.push(`orchestration.modelTiers.${tier}.${key} must be a non-empty string.`);
    }
  }
}

function pushNonEmptyStringError(errors, value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${label} must be a non-empty string.`);
  }
}

// Reserved rollout stages for every feature-stage key (routing.*, decisionPlane.*,
// continuity.*, learning.*). Stages promote off → shadow → canary → default;
// absence always means 'off'. Single source of truth — validators and stage
// resolvers share this set.
export const VALID_ROUTE_STAGES = new Set(['off', 'shadow', 'canary', 'default']);

// Generic stage resolver for dotted paths like 'decisionPlane.stage' or
// 'continuity.resumableRun.stage'. Absent config, absent key, non-object
// intermediate, or malformed stage value all resolve to 'off' — a bad config
// can never promote a feature. The validator reports the same malformed value
// as an error, so 'off' here is the safe fallback, not silent acceptance.
export function resolveConfigStage(config = null, path) {
  const keys = String(path ?? '').split('.');
  let node = config;
  for (const key of keys) {
    if (!isPlainObject(node)) return 'off';
    node = node[key];
  }
  return VALID_ROUTE_STAGES.has(node) ? node : 'off';
}

// decisionRuntime family stage resolver (V-03): resolves
// `decisionRuntime.<key>.stage` for one pinned family flag ('vm',
// 'supervisor', 'contract', 'adapters', 'promotion', 'diagnostics'). Same semantics as resolveConfigStage: absent config,
// absent family, non-string key, or malformed stage all resolve 'off'
// — a bad config can never promote a decisionRuntime slice.
export function resolveDecisionRuntimeStage(config = null, key = 'vm') {
  if (typeof key !== 'string' || key.trim() === '') return 'off';
  return resolveConfigStage(config, `decisionRuntime.${key}.stage`);
}

// C89 TASK-002 (SPEC §11): subagentOrchestrator family stage resolver —
// resolves `subagentOrchestrator.<key>.stage` for one pinned family flag
// ('telemetry', 'referenceHandoff', 'roleAdvice', 'contextSelection').
// Same grammar and semantics as resolveDecisionRuntimeStage: absent config,
// absent family, non-string key, or malformed stage all resolve 'off' — a
// bad config can never promote a subagentOrchestrator slice.
export function resolveSubagentOrchestratorStage(config = null, key = 'telemetry') {
  if (typeof key !== 'string' || key.trim() === '') return 'off';
  return resolveConfigStage(config, `subagentOrchestrator.${key}.stage`);
}

// Pushes a stage-enum error when `node.stage` is present but not reserved.
// Absent stage is valid (absence = 'off'); a non-object node is reported by
// the caller's own "must be an object" check.
function pushStageError(errors, node, label) {
  if (node.stage !== undefined && !VALID_ROUTE_STAGES.has(node.stage)) {
    errors.push(`${label}.stage must be one of: ${[...VALID_ROUTE_STAGES].join(', ')}.`);
  }
}

// C85 BL-016 (SPEC FR-004): the closed verification-depth enum the crossCheck
// overrides may tighten/loosen within — kept here (not imported from
// src/index/crossCheckMatrix.js) so core never depends on the index layer.
// The parity test pins this set against the matrix module's CROSS_CHECK_DEPTHS.
export const VALID_CROSS_CHECK_DEPTHS = new Set(['none', 'runnable', 'review-round', 'escalate']);

// The only keys a bound leaf may carry; every other key inside crossCheck is
// rejected so a later milestone cannot smuggle an unbounded knob through the
// maintainer config.
const CROSS_CHECK_BOUND_KEYS = new Set(['depth', 'minDepth', 'maxDepth']);
const CROSS_CHECK_SECTION_KEYS = new Set(['enabled', 'byRole', 'byModel']);

// Validates one crossCheck bound leaf or project map. A node carrying any of
// depth/minDepth/maxDepth IS a bound leaf — its remaining keys must be bound
// keys too, and every depth value must be in the enum. Otherwise the node is
// treated as a {project|'*' → bound} map and each value is re-validated.
function validateCrossCheckBound(errors, node, label) {
  if (!isPlainObject(node)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  const carriesBoundKey = Object.keys(node).some((key) => CROSS_CHECK_BOUND_KEYS.has(key));
  if (carriesBoundKey) {
    for (const [key, value] of Object.entries(node)) {
      if (!CROSS_CHECK_BOUND_KEYS.has(key)) {
        errors.push(`crossCheck.${label}.${key} is not a supported override key (expected depth, minDepth, maxDepth).`);
      } else if (!VALID_CROSS_CHECK_DEPTHS.has(value)) {
        errors.push(`crossCheck.${label}.${key} must be one of: ${[...VALID_CROSS_CHECK_DEPTHS].join(', ')}.`);
      }
    }
    return;
  }
  for (const [project, leaf] of Object.entries(node)) {
    validateCrossCheckBound(errors, leaf, `${label}.${project}`);
  }
}

// crossCheck section: maintainer-level bounded overrides, shipped ON.
// Optional-present like routing.* — absent → valid (pre-C85 configs); present
// → only the reserved keys, enum-constrained depth bounds, no freeform knobs.
function validateCrossCheck(errors, crossCheck) {
  if (crossCheck === undefined) return;
  if (!isPlainObject(crossCheck)) {
    errors.push('crossCheck must be an object.');
    return;
  }
  for (const key of Object.keys(crossCheck)) {
    if (!CROSS_CHECK_SECTION_KEYS.has(key)) {
      errors.push(`crossCheck.${key} is not a supported key (expected enabled, byRole, byModel).`);
    }
  }
  if (crossCheck.enabled !== undefined) {
    pushBooleanError(errors, crossCheck.enabled, 'crossCheck.enabled');
  }
  for (const mapKey of ['byRole', 'byModel']) {
    const map = crossCheck[mapKey];
    if (map === undefined) continue;
    if (!isPlainObject(map)) {
      errors.push(`crossCheck.${mapKey} must be an object.`);
      continue;
    }
    for (const [name, entry] of Object.entries(map)) {
      validateCrossCheckBound(errors, entry, `${mapKey}.${name}`);
    }
  }
}

export function buildDefaultRuntimeConfig(overrides = {}) {
  const safeOverrides = isPlainObject(overrides) ? overrides : {};

  const config = mergeObjects({
    version: PACKAGE_VERSION,
    agent: 'claude-code',
    autonomy: {
      level: 'balanced',
      affectVerification: true,
      affectDelegation: true,
    },
    rescue: {
      autoRollover: 'auto',
      maxTurns: 40,
    },
    shellWatch: {
      enabled: true,
      staleMinutes: 20,
      autoKillSelfMatchingLoops: true,
    },
    security: {
      sensitiveDataGate: true,
      allowlistPath: '.ukit/storage/security/allowlist.json',
    },
    compact: {
      enabled: true,
      bestTokens: loadShippedCompactBudget().bestTokens,
      okTokens: loadShippedCompactBudget().okTokens,
      mandatoryTokens: loadShippedCompactBudget().mandatoryTokens,
      stopTokens: loadShippedCompactBudget().stopTokens,
      maxPromptInjectionChars: 4000,
      gatewayLimitTokens: null,
      contextRotDetection: true,
      askBeforeDrop: true,
      agentContext: {
        enabled: true,
        decisionAgent: 'ukit-small-task-maintainer',
        executionMode: 'sidecar-parallel',
        mustNotBlockMainTask: true,
        targets: {
          claude: { autoCompact: true, mode: 'precompact-reinject', preserveExistingHooks: true },
          // 'precompact-reinject' like claude, NOT codex's 'soft-handoff': omp exposes real
          // pre-compaction hook events, so there is nothing to work around with a state file.
          omp: { autoCompact: true, mode: 'precompact-reinject', preserveExistingHooks: true },
          codex: {
            autoCompact: true,
            mode: 'soft-handoff',
            compactTarget: 150,
            compactTargetUnit: 'lines',
            compactTargetRecommendedRange: [120, 170],
            compactTargetMax: 170,
          },
        },
      },
      codexContext: {
        enabled: true,
        autoCompact: true,
        budgetTokens: 100_000,
        compactTarget: 150,
        compactTargetUnit: 'lines',
        compactTargetRecommendedRange: [120, 170],
        compactTargetMax: 170,
        decisionAgent: 'ukit-small-task-maintainer',
        mode: 'soft-handoff',
        preserve: [
          'current-goal',
          'non-negotiable-rules',
          'active-files',
          'decisions',
          'unresolved-failures',
          'verification-evidence',
          'next-actions',
        ],
      },
    },
    tokenPipeline: {
      inputCompression: true,
      outputCompression: true,
      promptCache: true,
      outputMaxTokens: 600,
      outputMaxLines: 40,
      maxResultCharacters: 8000,
    },
    router: {
      enabled: true,
      defaultModel: 'claude-sonnet-5',
    },
    // M01.1 stage keys (docs/pstack/MIGRATION_ROLLBACK named-keys table). Every stage
    // key treats absence as "off"; stages promote off -> shadow -> canary -> default.
    // 3.3.0 zero-config: every routing stage ships 'default'. escalation at
    // 'default' enforces verification evidence at Stop for high-risk routes —
    // self-healing (run the verification), never a hard deadlock.
    routing: {
      routeSchema: { stage: 'default' },
      rigor: { stage: 'default' },
      fastPath: { stage: 'default' },
      escalation: { stage: 'default' },
    },
    // C85 BL-016 (SPEC FR-004): adaptive cross-check depth overrides.
    // Maintainer-level config only — no user-facing settings. Bounded
    // {role|model}×{project} overrides may tighten/loosen the resolved
    // verification depth within the closed enum (none | runnable |
    // review-round | escalate); the depth matrix stays the resolver.
    // Absent/empty maps mean "matrix defaults apply" — the feature ships ON.
    crossCheck: {
      enabled: true,
      byRole: {},
      byModel: {},
    },
    // C52 M07: `unic-decision` is the owner's local non-LLM Lava/JEV model in
    // UNIC Provider. Its OpenAI-compatible API is transport only, not proof of
    // remote hosting or generative-LLM billing. Preferred for every bounded
    // decision since 3.1.9 — stage ships 'default'; `enabled:false` is the
    // global emergency disable and deterministic policy still fills any gap
    // (unavailable/timeout/invalid outcomes).
    decisionPlane: {
      enabled: true,
      stage: 'default',
      logicalModel: 'unic-decision',
      checkpoints: {
        default: 'unic-decision',
        english: 'unic-decision',
        unknownLanguage: 'unic-decision',
      },
      timeoutMs: 5000,
      maxStateTokens: { multilingual: 1024, english: 512 },
      maxEnumLabels: 11,
      maxBatchQuestions: 8,
      preflightRequired: true,
      portableReasoningEfforts: ['low', 'medium', 'high', 'max'],
      leaseChoices: [1, 2, 5, 10],
      cachePolicy: {
        decideBeforeLane: true,
        freezeCacheSensitiveFields: true,
        requireVerifiedNativeUpdate: true,
      },
      circuitBreaker: { failureThreshold: 3, cooldownMs: 30_000 },
      // Route shadow is observation-only (no consumer): strictly opt-in, bounded
      // by a per-day call budget, a hard timeout and a rejection cooldown.
      routeShadow: { enabled: false, maxPerDay: 20, timeoutMs: 8000, rejectCooldownMs: 600_000 },
      // Per-family stage overrides (preflight, route, capability, verify,
      // resume, learn, …) — absence = 'off'; names are declared by the
      // decision registry, not here.
      // V5-03/14 Auto Decision: apply the safe+reversible recommendation (route.intent-kind.v1)
      // when confident; near-tied owner-preference options become a simple choice list.
      // `enabled:false` restores shadow-only; `inline` fills the cache in the route helper so the
      // answer applies the same turn; the prompt hook asks inline too, bounded by its deadline and
      // `hookInlineMs` (default 1500) — only when `hookInline:true`: V5-03 #460 measured the hook's
      // inline ask as slower overall (gateway rarely fits the 3 s hook deadline), so the default
      // hook path is cache-only (the next prompt applies the cached answer).
      accept: { enabled: true, confidenceThreshold: 0.8, equivalenceMargin: 0.05, inline: true, hookInline: false },
      families: {},
      // M3 held-out canary promotion gate (src/decision/heldOutEval.js): agreement of the model with the
      // independent rule-based reference labels. Never relaxed by the evaluated model.
      heldOutEval: { minKappa: 0.6, minAccuracy: 0.85, minItems: 50 },
    },
    // SPEC-model-roles: role→tier map injected into delegating-lane route output.
    // Values are tier names or 'inherit-parent' — never raw provider model IDs.
    modelRoles: {
      code: 'code',
      judgment: 'smart',
      'review-panel': ['smart', 'code', 'lite'],
      'fast-worker': 'lite',
      vision: 'vision',
    },
    orchestration: {
      enabled: true,
      orchestratorModel: 'claude-opus-5',
      permissionMode: 'unattended',
      director: { ...DEFAULT_DIRECTOR },
      // FR-003: eval-subprocess gate for rendered omp approval (tools.approval.eval).
      // Fail-closed: only an explicit user `true` renders `eval: allow`; absent,
      // false, or an unreadable config all render `deny`. Migration never sets it.
      allowUnsafeEval: false,
      contracts: buildConfigContracts(),
      modelTiers: {
        // ompRole is the .omp/config.yml modelRoles key this tier binds to.
        lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' },
        code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' },
        smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' },
        vision: {
          claudeModel: 'unic-vision',
          genericModel: 'unic-vision',
          ompRole: 'vision',
          fallbackModel: 'claude-sonnet-5',
          capabilityTier: true,
          note: 'Capability tier, not a cost tier. Orthogonal to lite/code/smart — never insert into escalation.tierOrder. fallbackModel is used when unicMode is off.',
        },
      },
      escalation: {
        enabled: true,
        // C85 BL-018: fix-loop repeat counting joins on routeFingerprint/
        // requestKey (historySignals.fixLoopCount) — never session-wide
        // counters (GAP M12). At debugLoopThreshold the lane deepens through
        // the laneDeepening/verificationDepth decision; laneDeepening:false
        // keeps the tier-bump ladder only. debugLoopThreshold is the shared
        // threshold for tier-bump AND lane escalation.
        debugLoopThreshold: 2,
        laneDeepening: true,
        tierOrder: ['lite', 'code', 'smart'],
        cap: 'smart',
        // v4 M2 S3: escalation is a bounded lease (attempt units + wall-clock expiry).
        // Defaults mirror fix-loop-escalation.mjs DEFAULT_LEASE_ATTEMPTS / _TTL_MS.
        leaseAttempts: 3,
        leaseTtlMs: 30 * 60 * 1000,
      },
    },
    codeIntel: {
      enabled: true,
      router: { enabled: true, defaultMode: 'auto' },
      budgets: {
        peek: 500,
        targeted: 2000,
        impact: 3000,
        explore: 4000,
        deep_flow: 6000,
        analogy: 4000,
      },
      freshness: { guardLevel: 'L0', autoRefresh: false, incremental: true },
      retriever: {
        limit: 20,
        bm25: { k1: 1.2, b: 0.75 },
        merge: 'rrf',
        rrfK: 60,
        weights: { exact: 1.0, symbol: 1.2, bm25: 0.8, semantic: 1.0, vector: 0.6 },
      },
      impact: { defaultDepth: 2, maxDepth: 4, maxNodes: 200 },
      diagnostics: { enabled: true, timeoutMs: 8000 },
      providers: { semantic: 'null' },
      // C30 additive blocks (SPEC §10 — TASK-222 single owner).
      embedding: { provider: 'hashed', dimensions: 256 },
      analogy: { enabled: true, limit: 5 },
      cochange: { enabled: true, maxCommits: 500, minCount: 2, timeoutMs: 5000 },
      summaries: { enabled: true, maxItems: 5 },
      graph: { enabled: true, store: 'json' },
    },
    memoryV2: {
      enabled: true,
      autoMigrate: true,
      episodeTtlDays: 90,
      promotion: { episodeToRuleRequiresApproval: true },
      recall: { maxRecords: 8 },
      // M06 rollout flags (SPEC §5 FR-001): per-plane stage on the shared
      // off→shadow→canary→default ladder. 3.3.0 zero-config: every plane
      // ships 'default'. killSwitch is absolute.
      eligibility: { stage: 'default' },
      writer: { stage: 'default' },
      index: { stage: 'default' },
      decision: { stage: 'default' },
      canaryProjects: [],
      killSwitch: false,
    },
    // Index query (3.5.5): opt-in RRF fusion of the hashed-embedding lane for weak natural
    // queries. Off by default: it lowered natural-en top-3 and mirror-over-original on the
    // gold bench. Read by queryCodeIndex from .ukit/storage/config.json -> index.fusion.
    index: { fusion: false },
    memory: {
      enabled: true,
      progressiveRetrieval: true,
      maxInjectionTokens: 320,
      archiveAfterDays: 30,
      maxSessions: 20,
      maxArchivedSessions: 50,
      maxPatternCandidates: 50,
      redactSecrets: true,
      // Capped core + every docs/memory/*.md detail file (3.5.4; one directory
      // level, expanded by recallEngine.expandMemorySources). A missing directory
      // contributes nothing, so a project with only docs/MEMORY.md behaves as before.
      sources: ['docs/MEMORY.md', 'docs/memory/*.md'],
      // Record write gate (3.5.4): 'strict' (default) = size cap, secrets, source
      // evidence and near-duplicate checks on every non-generated record write;
      // 'off' = no gate. scope user needs no file evidence. See writeGate.js.
      writeGate: 'strict',
      // Topic pages (3.5.5, docs/memory/topics/*.md, `ukit memory topic`): recall = pages
      // are recall documents (inert until a page is built); hint = the edit hint names
      // the module page (a path only, never the page text).
      topics: { recall: true, hint: true },
      // Optional CLI-only recall lanes (3.5.5), both off: vector = embedding
      // cosine fused with BM25 by RRF; rerank = unic-decision confirms the top
      // candidates (stage off|shadow|canary|default; active at canary/default).
      recall: { vector: { enabled: false }, rerank: { stage: 'off' } },
      editHints: { enabled: true, mirrors: [], ignoreMirrors: [], coChange: false },
    },
    validation: {
      enabled: true,
      autoRetry: true,
      maxRetries: 1,
      confidenceThreshold: 50,
    },
    // Phase-4 learning loop (SPEC §8a). 3.3.0 zero-config: applyMode 'auto'
    // lets the self-improve cycle apply clamped one-step tuning through the
    // .ukit/storage/learning/tuned.json overlay (src/learning/tunedOverlay.js);
    // 'manual' = suggestions only, 'off' = nothing computed.
    learning: {
      feedback: { enabled: true, maxEvents: 200 },
      proposals: { minCount: 3, minSessions: 2 },
      episodes: { autoWrite: true },
      tuning: { enabled: true, applyMode: 'auto' },
      // 3.3.0: automatic collect → learn → apply pass (src/learning/selfImprove.js).
      // codeProposals: AUTO task-file lane (SELF_IMPROVE_CODE_LANE plan).
      // codeProposalsCommit is a reserved hard-false — writing a task file is
      // the ceiling; self-improve never commits code (clamped below).
      selfImprove: { enabled: true, codeProposals: true, codeProposalsCommit: false },
    },
    // C52 M04.1 compact resumable state (SPEC §5 FR-012–FR-015): a bounded
    // resumable-run record per route so a compacted session resumes mid-task.
    continuity: {
      resumableRun: { stage: 'default' },
    },
    // C63 DR-02 + C64 DR-03/04 + C66 DR-06 + C67 DR-07/08 + C69 DR-10
    // decision-first-runtime (SPEC §2 G1-FR07, §2 G2-FR07/08, §2 G4-FR07,
    // §2 G5-FR07, §2 G7-FR04/07). Pinned keys — `decisionRuntime.contract`
    // gates the G1 contract/eventStore prototype; `decisionRuntime.supervisor`
    // gates the G2 owned-process supervisor; `decisionRuntime.vm` gates the
    // G4 plan-VM engine; `decisionRuntime.adapters` gates the G5 adapters
    // slice; `decisionRuntime.promotion`
    // gates the G6 caller-wait promotion profile;
    // `decisionRuntime.diagnostics` gates the G7 explainable-trace /
    // replay / support-record readers. 3.3.0 zero-config: every family ships
    // 'shadow' — evidence is recorded while the deterministic owners stay
    // authoritative; promotion.js promotes a family only once its frozen
    // PROMOTION_CRITERIA hold on sampled runs. diagnostics ships 'default'
    // (sanitized support records, explicit CLI act).
    decisionRuntime: {
      contract: { stage: 'shadow' },
      supervisor: { stage: 'shadow' },
      vm: { stage: 'shadow' },
      adapters: { stage: 'shadow' },
      promotion: { stage: 'shadow' },
      diagnostics: { stage: 'default' },
    },

    // C89 TASK-002 (SPEC §11): subagentOrchestrator family — pinned keys
    // `telemetry` (child-run usage provenance records), `referenceHandoff`
    // (contract/result-envelope handoff), `roleAdvice` (typed delegation
    // shadow) and `contextSelection` (context manifest). All ship 'off':
    // telemetry is opt-in shadow observation and the other three gates are
    // behavior changes — a bad or absent value can never promote a slice.
    subagentOrchestrator: {
      telemetry: { stage: 'off' },
      referenceHandoff: { stage: 'off' },
      roleAdvice: { stage: 'off' },
      contextSelection: { stage: 'off' },
    },
    // Flight recorder (docs/OBSERVABILITY.md): 'default' activates recorder,
    // analytics, support projection and evaluation. 'off' is the kill switch.
    observability: { stage: 'default' },
    safePatch: {
      enabled: true,
      strictSharedRisk: true,
      advisoryOnly: true,
      largeFileLineThreshold: 800,
      largeFileByteThreshold: 200_000,
      backupEnabled: true,
      backupRetentionDays: 30,
      deltaMaxChangedLines: 120,
      deltaMaxHunks: 3,
      deltaMaxDiffCells: 2_000_000,
    },
    solReview: {
      enabled: true,
      reviewerModel: 'unic-sol',
      effort: 'high',
      timeoutMs: 600_000,
      maxRounds: 3,
      plugin: { autoInstall: true },
      advisor: { enabled: true, autoHint: false, timeoutMs: 300_000, maxCallsPerTask: 40, maxNotes: 8, repoAccess: false },
    },
    subagents: {
      enabled: true,
      smallTaskModel: 'unic-lite',
      smallTaskAgent: 'ukit-small-task-maintainer',
      visionEnabled: true,
      visionModel: 'unic-vision',
      visionAgent: 'ukit-vision-analyst',
      visionCacheDir: '.ukit/storage/cache/vision',
      visionMaxImages: 3,
      visionMaxBytes: 10_485_760,
      visionRetain: 20,
      visionSessionTtlHours: 24,
      smallTaskUseCases: [
        'task-cleanup',
        'compact-decision',
        'codex-context-budget',
        'doc-summarization',
        'classification',
        'small-decision',
        'auto-triage',
        'queue-maintenance',
        'workspace-maintenance',
      ],
      keepMainModelFor: [
        'security',
        'risky-code-change',
        'release',
        'data-loss',
        'architecture-decision',
        'deep-reasoning',
      ],
      decisionPolicy: {
        nonBlocking: true,
        endUserInvisible: true,
        handBackOnRisk: true,
        executionMode: 'sidecar-parallel',
        mustNotBlockMainTask: true,
        maxSidecarWaitMs: 0,
        optimizeOrder: ['quality', 'safety', 'speed', 'token-discipline'],
        decisions: [
          'fast-vs-slow-lane',
          'safe-vs-risky-lane',
          'skill-routing-needed',
          'step-budget-enough',
          'compact-now-or-later',
          'codex-context-budget',
          'summarize-docs-or-keep-detail',
        ],
        stepBudgets: {
          trivial: { maxSteps: 1, verification: 'skip-unless-risky', label: 'LITE' },
          simple: { maxSteps: 2, verification: 'targeted-if-covered', label: 'LITE' },
          sharedSimple: { maxSteps: 3, verification: 'targeted-then-widen-on-risk', label: 'FULL' },
          nonTrivial: { maxSteps: 4, verification: 'targeted-then-widen-on-risk', label: 'FULL' },
        },
      },
    },
    techIntel: {
      enabled: true,
      autoRoute: true,
      timeoutMs: 20000,
      maxOutputBytes: 6144,
      cache: { maxEntries: 64, maxBytes: 256 * 1024 * 1024, ttlDays: 30 },
    },
    // Universal Code Mode (.claude/ukit/codemode). Off until `ukit codemode enable`; mirrors CODE_MODE_DEFAULTS in codemode/policy.mjs.
    codeMode: {
      enabled: false,
      mode: 'auto',
      writes: false,
      budgets: {
        heapBytes: 64 * 1024 * 1024,
        stackBytes: 1024 * 1024,
        deadlineMs: 60000,
        maxToolCalls: 200,
        maxBatch: 16,
        maxResultBytes: 32768,
        maxProgramBytes: 65536,
        maxToolResultBytes: 1024 * 1024,
        maxConcurrent: 4,
        maxIntermediateBytes: 8 * 1024 * 1024,
      },
      breaker: { threshold: 2, cooldownMs: 60000, maxCooldownMs: 900000, halfOpenProbes: 1, budgetViolationThreshold: 3 },
      registry: { ttlMs: 7 * 24 * 3600 * 1000, maxEntries: 200 },
      diagnostics: { retentionHours: 24, maxBytes: 50 * 1024 * 1024 },
    },
  }, safeOverrides);

  // learning.selfImprove.codeProposalsCommit is hard-false forever: writing an
  // AUTO task file is the ceiling of the code lane — applying/committing a
  // patch is always the executor's job under test + review. A user-provided
  // `true` is silently clamped, never honored.
  if (isPlainObject(config.learning?.selfImprove)) {
    config.learning.selfImprove.codeProposalsCommit = false;
  }
  return config;
}

export function validateRuntimeConfig(config) {
  const errors = [];

  if (!isPlainObject(config)) {
    return { valid: false, errors: ['Runtime config root must be an object.'] };
  }

  if (typeof config.version !== 'string' || config.version.trim() === '') {
    errors.push('version must be a non-empty string.');
  }

  const VALID_AUTONOMY_LEVELS = new Set(['conservative', 'balanced', 'free-run', 'vibecode']);
  if (!isPlainObject(config.autonomy)) {
    errors.push('autonomy must be an object.');
  } else {
    if (!VALID_AUTONOMY_LEVELS.has(config.autonomy.level)) {
      errors.push(`autonomy.level must be one of: ${[...VALID_AUTONOMY_LEVELS].join(', ')}.`);
    }
    pushBooleanError(errors, config.autonomy.affectVerification, 'autonomy.affectVerification');
    pushBooleanError(errors, config.autonomy.affectDelegation, 'autonomy.affectDelegation');
  }

  if (config.techIntel !== undefined) {
    const t = config.techIntel;
    if (!isPlainObject(t)) {
      errors.push('techIntel must be an object.');
    } else {
      pushBooleanError(errors, t.enabled, 'techIntel.enabled');
      pushBooleanError(errors, t.autoRoute, 'techIntel.autoRoute');
      pushPositiveNumberError(errors, t.timeoutMs, 'techIntel.timeoutMs');
      pushPositiveNumberError(errors, t.maxOutputBytes, 'techIntel.maxOutputBytes');
      if (!isPlainObject(t.cache)) {
        errors.push('techIntel.cache must be an object.');
      } else {
        pushPositiveNumberError(errors, t.cache.maxEntries, 'techIntel.cache.maxEntries');
        pushPositiveNumberError(errors, t.cache.maxBytes, 'techIntel.cache.maxBytes');
        pushPositiveNumberError(errors, t.cache.ttlDays, 'techIntel.cache.ttlDays');
      }
    }
  }

  if (config.codeMode !== undefined) {
    const c = config.codeMode;
    if (!isPlainObject(c)) {
      errors.push('codeMode must be an object.');
    } else {
      if (c.enabled !== undefined) pushBooleanError(errors, c.enabled, 'codeMode.enabled');
      if (c.writes !== undefined) pushBooleanError(errors, c.writes, 'codeMode.writes');
      if (c.mode !== undefined && !['auto', 'traditional', 'prefer'].includes(c.mode)) {
        errors.push('codeMode.mode must be one of: auto, traditional, prefer.');
      }
      const sections = { budgets: null, breaker: ['threshold', 'cooldownMs', 'maxCooldownMs', 'budgetViolationThreshold'], registry: ['ttlMs', 'maxEntries'], diagnostics: ['retentionHours', 'maxBytes'] };
      for (const [name, keys] of Object.entries(sections)) {
        const section = c[name];
        if (section === undefined) continue;
        if (!isPlainObject(section)) {
          errors.push(`codeMode.${name} must be an object.`);
          continue;
        }
        for (const key of keys ?? Object.keys(section)) {
          if (section[key] !== undefined) pushPositiveNumberError(errors, section[key], `codeMode.${name}.${key}`);
        }
      }
    }
  }

  if (config.shellWatch !== undefined) {
    if (!isPlainObject(config.shellWatch)) {
      errors.push('shellWatch must be an object.');
    } else {
      pushBooleanError(errors, config.shellWatch.enabled, 'shellWatch.enabled');
      pushPositiveNumberError(errors, config.shellWatch.staleMinutes, 'shellWatch.staleMinutes');
      pushBooleanError(errors, config.shellWatch.autoKillSelfMatchingLoops, 'shellWatch.autoKillSelfMatchingLoops');
    }
  }

  if (!isPlainObject(config.security)) {
    errors.push('security must be an object.');
  } else {
    pushBooleanError(errors, config.security.sensitiveDataGate, 'security.sensitiveDataGate');
    pushNonEmptyStringError(errors, config.security.allowlistPath, 'security.allowlistPath');
  }

  if (!VALID_AGENTS.has(config.agent)) {
    errors.push(`agent must be one of: ${[...VALID_AGENTS].join(', ')}.`);
  }

  if (config.rescue !== undefined) {
    if (!isPlainObject(config.rescue)) {
      errors.push('rescue must be an object.');
    } else {
      if (config.rescue.autoRollover !== undefined && !['auto', 'on', 'off'].includes(config.rescue.autoRollover)) {
        errors.push("rescue.autoRollover must be one of: auto, on, off.");
      }
      if (config.rescue.maxTurns !== undefined) pushPositiveNumberError(errors, config.rescue.maxTurns, 'rescue.maxTurns');
    }
  }

  if (!isPlainObject(config.compact)) {
    errors.push('compact must be an object.');
  } else {
    pushBooleanError(errors, config.compact.enabled, 'compact.enabled');
    for (const key of ['bestTokens', 'okTokens', 'mandatoryTokens', 'stopTokens']) {
      pushPositiveNumberError(errors, config.compact[key], `compact.${key}`);
    }
    // Legacy keys (tokenThreshold -> bestTokens, hardCapTokens -> stopTokens) stay optional.
    for (const key of ['tokenThreshold', 'hardCapTokens']) {
      if (config.compact[key] !== undefined) {
        pushPositiveNumberError(errors, config.compact[key], `compact.${key}`);
      }
    }
    // Optional real gateway context limit (null = unset); caps the host auto-compact window.
    if (config.compact.gatewayLimitTokens !== undefined && config.compact.gatewayLimitTokens !== null) {
      pushPositiveNumberError(errors, config.compact.gatewayLimitTokens, 'compact.gatewayLimitTokens');
    }
    // Aggregate UserPromptSubmit additionalContext cap (hook-chain-runner); optional for older configs.
    if (config.compact.maxPromptInjectionChars !== undefined) {
      pushPositiveNumberError(errors, config.compact.maxPromptInjectionChars, 'compact.maxPromptInjectionChars');
    }
    pushBooleanError(errors, config.compact.contextRotDetection, 'compact.contextRotDetection');
    pushBooleanError(errors, config.compact.askBeforeDrop, 'compact.askBeforeDrop');
    if (!isPlainObject(config.compact.agentContext)) {
      errors.push('compact.agentContext must be an object.');
    } else {
      pushBooleanError(errors, config.compact.agentContext.enabled, 'compact.agentContext.enabled');
      pushNonEmptyStringError(errors, config.compact.agentContext.decisionAgent, 'compact.agentContext.decisionAgent');
      pushNonEmptyStringError(errors, config.compact.agentContext.executionMode, 'compact.agentContext.executionMode');
      pushBooleanError(errors, config.compact.agentContext.mustNotBlockMainTask, 'compact.agentContext.mustNotBlockMainTask');
      if (!isPlainObject(config.compact.agentContext.targets)) {
        errors.push('compact.agentContext.targets must be an object.');
      }
    }
    if (!isPlainObject(config.compact.codexContext)) {
      errors.push('compact.codexContext must be an object.');
    } else {
      pushBooleanError(errors, config.compact.codexContext.enabled, 'compact.codexContext.enabled');
      pushBooleanError(errors, config.compact.codexContext.autoCompact, 'compact.codexContext.autoCompact');
      pushPositiveNumberError(errors, config.compact.codexContext.budgetTokens, 'compact.codexContext.budgetTokens');
      pushPositiveNumberError(errors, config.compact.codexContext.compactTarget, 'compact.codexContext.compactTarget');
      pushNonEmptyStringError(errors, config.compact.codexContext.compactTargetUnit, 'compact.codexContext.compactTargetUnit');
      if (!Array.isArray(config.compact.codexContext.compactTargetRecommendedRange)) {
        errors.push('compact.codexContext.compactTargetRecommendedRange must be an array.');
      }
      pushPositiveNumberError(errors, config.compact.codexContext.compactTargetMax, 'compact.codexContext.compactTargetMax');
      if (Number(config.compact.codexContext.compactTarget) > Number(config.compact.codexContext.compactTargetMax)) {
        errors.push('compact.codexContext.compactTarget must be <= compact.codexContext.compactTargetMax.');
      }
      pushNonEmptyStringError(errors, config.compact.codexContext.decisionAgent, 'compact.codexContext.decisionAgent');
      pushNonEmptyStringError(errors, config.compact.codexContext.mode, 'compact.codexContext.mode');
      if (!Array.isArray(config.compact.codexContext.preserve)) {
        errors.push('compact.codexContext.preserve must be an array.');
      }
    }
  }

  if (!isPlainObject(config.tokenPipeline)) {
    errors.push('tokenPipeline must be an object.');
  } else {
    pushBooleanError(errors, config.tokenPipeline.inputCompression, 'tokenPipeline.inputCompression');
    pushBooleanError(errors, config.tokenPipeline.outputCompression, 'tokenPipeline.outputCompression');
    pushBooleanError(errors, config.tokenPipeline.promptCache, 'tokenPipeline.promptCache');
    // FR-001: optional-present — absent keys fall back to code defaults on merge;
    // when present they must be positive numbers.
    if (config.tokenPipeline.outputMaxTokens !== undefined) {
      pushPositiveNumberError(errors, config.tokenPipeline.outputMaxTokens, 'tokenPipeline.outputMaxTokens');
    }
    if (config.tokenPipeline.outputMaxLines !== undefined) {
      pushPositiveNumberError(errors, config.tokenPipeline.outputMaxLines, 'tokenPipeline.outputMaxLines');
    }
    const resultLimit = config.tokenPipeline.maxResultCharacters;
    if (resultLimit !== undefined && !(typeof resultLimit === 'number' && Number.isFinite(resultLimit) && resultLimit >= 0)) {
      errors.push('tokenPipeline.maxResultCharacters must be 0 (off) or a positive number.');
    }
  }

  if (!isPlainObject(config.router)) {
    errors.push('router must be an object.');
  } else {
    pushBooleanError(errors, config.router.enabled, 'router.enabled');
    if (typeof config.router.defaultModel !== 'string' || config.router.defaultModel.trim() === '') {
      errors.push('router.defaultModel must be a non-empty string.');
    }
  }

  // C85 BL-016: crossCheck bounded overrides — optional-present, schema
  // bounded to the closed depth enum (VALID_CROSS_CHECK_DEPTHS).
  validateCrossCheck(errors, config.crossCheck);

  // routing.* stage keys are optional-present and additive-namespaced: absent → valid
  // (pre-M01.1 configs); present → each known stage key must hold a reserved stage.
  // Unknown siblings under routing.* stay valid so later milestones can add stages
  // without breaking older validators.
  if (config.routing !== undefined) {
    if (!isPlainObject(config.routing)) {
      errors.push('routing must be an object.');
    } else {
      for (const key of ['routeSchema', 'rigor', 'fastPath', 'escalation']) {
        const stageKey = config.routing[key];
        if (stageKey === undefined) {
          continue;
        }
        if (!isPlainObject(stageKey)) {
          errors.push(`routing.${key} must be an object.`);
        } else {
          pushStageError(errors, stageKey, `routing.${key}`);
        }
      }
    }
  }

  // C52 M07 decisionPlane — optional-present, additive-namespaced. Absent →
  // valid (pre-C52 configs); present → stage keys must hold reserved stages,
  // present fields must be well-typed. families.* accepts arbitrary family
  // names (declared by the decision registry) but every family stage is
  // enum-checked.
  if (config.decisionPlane !== undefined) {
    if (!isPlainObject(config.decisionPlane)) {
      errors.push('decisionPlane must be an object.');
    } else {
      const decisionPlane = config.decisionPlane;
      if (decisionPlane.enabled !== undefined) {
        pushBooleanError(errors, decisionPlane.enabled, 'decisionPlane.enabled');
      }
      pushStageError(errors, decisionPlane, 'decisionPlane');
      if (decisionPlane.timeoutMs !== undefined) {
        pushPositiveNumberError(errors, decisionPlane.timeoutMs, 'decisionPlane.timeoutMs');
      }
      if (decisionPlane.maxEnumLabels !== undefined) {
        pushPositiveNumberError(errors, decisionPlane.maxEnumLabels, 'decisionPlane.maxEnumLabels');
      }
      if (decisionPlane.maxBatchQuestions !== undefined) {
        pushPositiveNumberError(errors, decisionPlane.maxBatchQuestions, 'decisionPlane.maxBatchQuestions');
      }
      if (decisionPlane.preflightRequired !== undefined) {
        pushBooleanError(errors, decisionPlane.preflightRequired, 'decisionPlane.preflightRequired');
      }
      if (decisionPlane.maxStateTokens !== undefined) {
        if (!isPlainObject(decisionPlane.maxStateTokens)) {
          errors.push('decisionPlane.maxStateTokens must be an object.');
        } else {
          pushPositiveNumberError(errors, decisionPlane.maxStateTokens.multilingual, 'decisionPlane.maxStateTokens.multilingual');
          pushPositiveNumberError(errors, decisionPlane.maxStateTokens.english, 'decisionPlane.maxStateTokens.english');
        }
      }
      if (decisionPlane.checkpoints !== undefined) {
        if (!isPlainObject(decisionPlane.checkpoints)) {
          errors.push('decisionPlane.checkpoints must be an object.');
        } else {
          for (const key of ['default', 'english', 'unknownLanguage']) {
            if (decisionPlane.checkpoints[key] !== undefined) {
              pushNonEmptyStringError(errors, decisionPlane.checkpoints[key], `decisionPlane.checkpoints.${key}`);
            }
          }
        }
      }
      if (decisionPlane.leaseChoices !== undefined && !Array.isArray(decisionPlane.leaseChoices)) {
        errors.push('decisionPlane.leaseChoices must be an array.');
      }
      if (decisionPlane.portableReasoningEfforts !== undefined
        && !Array.isArray(decisionPlane.portableReasoningEfforts)) {
        errors.push('decisionPlane.portableReasoningEfforts must be an array.');
      }
      if (decisionPlane.cachePolicy !== undefined && !isPlainObject(decisionPlane.cachePolicy)) {
        errors.push('decisionPlane.cachePolicy must be an object.');
      }
      if (decisionPlane.circuitBreaker !== undefined) {
        if (!isPlainObject(decisionPlane.circuitBreaker)) {
          errors.push('decisionPlane.circuitBreaker must be an object.');
        } else {
          if (decisionPlane.circuitBreaker.failureThreshold !== undefined) {
            pushPositiveNumberError(errors, decisionPlane.circuitBreaker.failureThreshold, 'decisionPlane.circuitBreaker.failureThreshold');
          }
          if (decisionPlane.circuitBreaker.cooldownMs !== undefined) {
            pushPositiveNumberError(errors, decisionPlane.circuitBreaker.cooldownMs, 'decisionPlane.circuitBreaker.cooldownMs');
          }
        }
      }
      if (decisionPlane.accept !== undefined) {
        const accept = decisionPlane.accept;
        if (!isPlainObject(accept)) {
          errors.push('decisionPlane.accept must be an object.');
        } else {
          if (accept.enabled !== undefined) pushBooleanError(errors, accept.enabled, 'decisionPlane.accept.enabled');
          if (accept.inline !== undefined) pushBooleanError(errors, accept.inline, 'decisionPlane.accept.inline');
          if (accept.hookInline !== undefined) pushBooleanError(errors, accept.hookInline, 'decisionPlane.accept.hookInline');
          if (accept.hookInlineMs !== undefined) pushPositiveNumberError(errors, accept.hookInlineMs, 'decisionPlane.accept.hookInlineMs');
          if (accept.preferences !== undefined && (!isPlainObject(accept.preferences) || Object.values(accept.preferences).some((v) => typeof v !== 'string' || !v))) {
            errors.push('decisionPlane.accept.preferences must be an object of decision key -> non-empty value.');
          }
          for (const k of ['confidenceThreshold', 'equivalenceMargin']) {
            if (accept[k] !== undefined && !(Number.isFinite(accept[k]) && accept[k] >= 0 && accept[k] <= 1)) {
              errors.push(`decisionPlane.accept.${k} must be a number between 0 and 1.`);
            }
          }
        }
      }
      if (decisionPlane.families !== undefined) {
        if (!isPlainObject(decisionPlane.families)) {
          errors.push('decisionPlane.families must be an object.');
        } else {
          for (const [family, familyConfig] of Object.entries(decisionPlane.families)) {
            if (!isPlainObject(familyConfig)) {
              errors.push(`decisionPlane.families.${family} must be an object.`);
            } else {
              pushStageError(errors, familyConfig, `decisionPlane.families.${family}`);
            }
          }
        }
      }
    }
  }

  // C52 M04.1 continuity — optional-present; resumableRun carries one stage key.
  if (config.continuity !== undefined) {
    if (!isPlainObject(config.continuity)) {
      errors.push('continuity must be an object.');
    } else if (config.continuity.resumableRun !== undefined) {
      if (!isPlainObject(config.continuity.resumableRun)) {
        errors.push('continuity.resumableRun must be an object.');
      } else {
        pushStageError(errors, config.continuity.resumableRun, 'continuity.resumableRun');
      }
    }
  }

  // C63 DR-02 + C64 DR-03/04 + C67 DR-07/08 + C68 DR-09 + C69 DR-10
  // decisionRuntime — optional-present; carries one stage key per prototype
  // (pinned: decisionRuntime.contract, decisionRuntime.supervisor,
  // decisionRuntime.vm, decisionRuntime.adapters, decisionRuntime.promotion,
  // decisionRuntime.diagnostics). Absent →
  // valid; malformed stage → error + resolver falls back to 'off'. Retired
  // keys (decisionRuntime.scheduler/context/completion/quality/resourcePolicy,
  // experiments.*, learning.candidates/overlays — no reader, removed in
  // 3.5.6) are not validated, so old configs carrying them stay valid and
  // their values are ignored without a warning.
  if (config.decisionRuntime !== undefined) {
    if (!isPlainObject(config.decisionRuntime)) {
      errors.push('decisionRuntime must be an object.');
    } else {
      for (const key of ['contract', 'supervisor', 'vm', 'adapters', 'promotion', 'diagnostics']) {
        const stageKey = config.decisionRuntime[key];
        if (stageKey === undefined) continue;
        if (!isPlainObject(stageKey)) {
          errors.push(`decisionRuntime.${key} must be an object.`);
        } else {
          pushStageError(errors, stageKey, `decisionRuntime.${key}`);
        }
      }
    }
  }

  // C89 TASK-002 (SPEC §11) subagentOrchestrator — optional-present; one
  // stage key per pinned slice (subagentOrchestrator.telemetry,
  // .referenceHandoff, .roleAdvice, .contextSelection). Absent → valid;
  // malformed stage → error + resolver falls back to 'off'.
  if (config.subagentOrchestrator !== undefined) {
    if (!isPlainObject(config.subagentOrchestrator)) {
      errors.push('subagentOrchestrator must be an object.');
    } else {
      for (const key of ['telemetry', 'referenceHandoff', 'roleAdvice', 'contextSelection']) {
        const stageKey = config.subagentOrchestrator[key];
        if (stageKey === undefined) continue;
        if (!isPlainObject(stageKey)) {
          errors.push(`subagentOrchestrator.${key} must be an object.`);
        } else {
          pushStageError(errors, stageKey, `subagentOrchestrator.${key}`);
        }
      }
    }
  }

  // modelRoles is optional-present and additive-namespaced (SPEC-model-roles): absent →
  // valid (pre-v3 configs); present → must be an object. Entry-level issues (unknown
  // role, bad value) never error here — resolveModelRoles warns + falls back per entry
  // so a bad role value can never block the whole config.
  if (config.modelRoles !== undefined && !isPlainObject(config.modelRoles)) {
    errors.push('modelRoles must be an object.');
  } else if (isPlainObject(config.modelRoles)) {
    for (const [role, value] of Object.entries(config.modelRoles)) {
      if (Object.hasOwn(DEFAULT_MODEL_ROLES, role) && !isValidModelRoleValue(value)) {
        errors.push(`modelRoles.${role} must be a tier name (${[...MODEL_ROLE_TIERS].join('/')}), 'inherit-parent', or a non-empty array of those.`);
      }
    }
  }

  if (!isPlainObject(config.orchestration)) {
    errors.push('orchestration must be an object.');
  } else {
    pushBooleanError(errors, config.orchestration.enabled, 'orchestration.enabled');
    pushNonEmptyStringError(errors, config.orchestration.orchestratorModel, 'orchestration.orchestratorModel');
    // permissionMode is optional-present: absent → tolerated (pre-C35 configs);
    // present → must be a reserved mode.
    if (config.orchestration.permissionMode !== undefined
      && !VALID_PERMISSION_MODES.has(config.orchestration.permissionMode)) {
      errors.push(`orchestration.permissionMode must be one of: ${[...VALID_PERMISSION_MODES].join(', ')}.`);
    }
    if (config.orchestration.bindInheritingDispatch !== undefined) {
      pushBooleanError(errors, config.orchestration.bindInheritingDispatch, 'orchestration.bindInheritingDispatch');
    }
    if (config.orchestration.routeCooldownMs !== undefined) {
      pushPositiveNumberError(errors, config.orchestration.routeCooldownMs, 'orchestration.routeCooldownMs');
    }
    validateRouteFallback(errors, config.orchestration);
    validateModelTiers(errors, config.orchestration.modelTiers);
    const director = config.orchestration.director;
    if (director !== undefined) {
      if (!isPlainObject(director)) {
        errors.push('orchestration.director must be an object.');
      } else {
        if (!DIRECTOR_ENGINES.has(director.engine)) {
          errors.push(`orchestration.director.engine must be one of: ${[...DIRECTOR_ENGINES].join(', ')}.`);
        }
        if (director.model !== null && director.model !== undefined
          && (typeof director.model !== 'string' || director.model.trim() === '')) {
          errors.push('orchestration.director.model must be null (host default) or a non-empty string.');
        }
      }
    }
    const maxSub = config.orchestration.maxConcurrentSubagents;
    if (maxSub !== undefined && !(Number.isInteger(maxSub) && maxSub >= 1 && maxSub <= 8)) {
      errors.push('orchestration.maxConcurrentSubagents must be an integer between 1 and 8.');
    }
    const hostLimits = config.orchestration.hostSubagentLimits;
    if (hostLimits !== undefined) {
      if (!hostLimits || typeof hostLimits !== 'object' || Array.isArray(hostLimits)) errors.push('orchestration.hostSubagentLimits must be an object.');
      else for (const [k, v] of Object.entries(hostLimits)) {
        if (!['claude', 'codex', 'omp'].includes(k)) errors.push(`orchestration.hostSubagentLimits.${k} is not a supported host (claude, codex, omp).`);
        else if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 8)) errors.push(`orchestration.hostSubagentLimits.${k} must be null or an integer between 1 and 8.`);
      }
    }
    const heavyCap = config.orchestration.heavyJobCap;
    if (heavyCap !== undefined && !(Number.isInteger(heavyCap) && heavyCap >= 1 && heavyCap <= 8)) {
      errors.push('orchestration.heavyJobCap must be an integer between 1 and 8.');
    }
    const criticalFree = config.orchestration.criticalFreeMb;
    if (criticalFree !== undefined && !(Number.isInteger(criticalFree) && criticalFree >= 0)) {
      errors.push('orchestration.criticalFreeMb must be an integer of 0 or more (0 = off).');
    }
    if (config.orchestration.allowUnsafeEval !== undefined) {
      pushBooleanError(errors, config.orchestration.allowUnsafeEval, 'orchestration.allowUnsafeEval');
    }
    if (!isPlainObject(config.orchestration.contracts)) {
      errors.push('orchestration.contracts must be an object.');
    }
    const escalationLease = config.orchestration.escalation;
    if (isPlainObject(escalationLease)) {
      if (escalationLease.leaseAttempts !== undefined
        && !(Number.isInteger(escalationLease.leaseAttempts) && escalationLease.leaseAttempts > 0)) {
        errors.push('orchestration.escalation.leaseAttempts must be a positive integer.');
      }
      if (escalationLease.leaseTtlMs !== undefined) {
        pushPositiveNumberError(errors, escalationLease.leaseTtlMs, 'orchestration.escalation.leaseTtlMs');
      }
    }
  }

  if (config.index !== undefined) {
    if (!isPlainObject(config.index)) {
      errors.push('index must be an object.');
    } else if (config.index.fusion !== undefined) {
      pushBooleanError(errors, config.index.fusion, 'index.fusion');
    }
  }

  if (!isPlainObject(config.codeIntel)) {
    errors.push('codeIntel must be an object.');
  } else {
    const codeIntel = config.codeIntel;
    pushBooleanError(errors, codeIntel.enabled, 'codeIntel.enabled');
    if (!isPlainObject(codeIntel.router)) {
      errors.push('codeIntel.router must be an object.');
    } else {
      pushBooleanError(errors, codeIntel.router.enabled, 'codeIntel.router.enabled');
      const VALID_ROUTER_MODES = new Set(['auto', 'none', 'peek', 'targeted', 'explore', 'impact', 'deep_flow', 'analogy']);
      if (!VALID_ROUTER_MODES.has(codeIntel.router.defaultMode)) {
        errors.push(`codeIntel.router.defaultMode must be one of: ${[...VALID_ROUTER_MODES].join(', ')}.`);
      }
    }
    if (!isPlainObject(codeIntel.budgets)) {
      errors.push('codeIntel.budgets must be an object.');
    } else {
      for (const key of ['peek', 'targeted', 'impact', 'explore', 'deep_flow', 'analogy']) {
        pushPositiveNumberError(errors, codeIntel.budgets[key], `codeIntel.budgets.${key}`);
      }
    }
    if (!isPlainObject(codeIntel.freshness)) {
      errors.push('codeIntel.freshness must be an object.');
    } else {
      const VALID_GUARD_LEVELS = new Set(['L0', 'L1', 'L2', 'L3', 'L4']);
      if (!VALID_GUARD_LEVELS.has(codeIntel.freshness.guardLevel)) {
        errors.push(`codeIntel.freshness.guardLevel must be one of: ${[...VALID_GUARD_LEVELS].join(', ')}.`);
      }
      pushBooleanError(errors, codeIntel.freshness.autoRefresh, 'codeIntel.freshness.autoRefresh');
      pushBooleanError(errors, codeIntel.freshness.incremental, 'codeIntel.freshness.incremental');
    }
    if (!isPlainObject(codeIntel.retriever)) {
      errors.push('codeIntel.retriever must be an object.');
    } else {
      pushPositiveNumberError(errors, codeIntel.retriever.limit, 'codeIntel.retriever.limit');
      if (!isPlainObject(codeIntel.retriever.bm25)) {
        errors.push('codeIntel.retriever.bm25 must be an object.');
      } else {
        pushPositiveNumberError(errors, codeIntel.retriever.bm25.k1, 'codeIntel.retriever.bm25.k1');
        pushPositiveNumberError(errors, codeIntel.retriever.bm25.b, 'codeIntel.retriever.bm25.b');
      }
      const VALID_RETRIEVER_MERGES = new Set(['rrf', 'concat']);
      if (!VALID_RETRIEVER_MERGES.has(codeIntel.retriever.merge)) {
        errors.push(`codeIntel.retriever.merge must be one of: ${[...VALID_RETRIEVER_MERGES].join(', ')}.`);
      }
      pushPositiveNumberError(errors, codeIntel.retriever.rrfK, 'codeIntel.retriever.rrfK');
      if (!isPlainObject(codeIntel.retriever.weights)) {
        errors.push('codeIntel.retriever.weights must be an object.');
      } else {
        for (const lane of ['exact', 'symbol', 'bm25', 'semantic', 'vector']) {
          if (typeof codeIntel.retriever.weights[lane] !== 'number' || Number.isNaN(codeIntel.retriever.weights[lane])) {
            errors.push(`codeIntel.retriever.weights.${lane} must be a number.`);
          }
        }
      }
    }
    if (!isPlainObject(codeIntel.impact)) {
      errors.push('codeIntel.impact must be an object.');
    } else {
      pushPositiveNumberError(errors, codeIntel.impact.defaultDepth, 'codeIntel.impact.defaultDepth');
      pushPositiveNumberError(errors, codeIntel.impact.maxDepth, 'codeIntel.impact.maxDepth');
      pushPositiveNumberError(errors, codeIntel.impact.maxNodes, 'codeIntel.impact.maxNodes');
    }
    if (!isPlainObject(codeIntel.diagnostics)) {
      errors.push('codeIntel.diagnostics must be an object.');
    } else {
      pushBooleanError(errors, codeIntel.diagnostics.enabled, 'codeIntel.diagnostics.enabled');
      pushPositiveNumberError(errors, codeIntel.diagnostics.timeoutMs, 'codeIntel.diagnostics.timeoutMs');
    }
    if (!isPlainObject(codeIntel.providers)) {
      errors.push('codeIntel.providers must be an object.');
    } else {
      pushNonEmptyStringError(errors, codeIntel.providers.semantic, 'codeIntel.providers.semantic');
    }
    // C30 additive blocks (SPEC §10 — TASK-222).
    if (!isPlainObject(codeIntel.embedding)) {
      errors.push('codeIntel.embedding must be an object.');
    } else {
      const VALID_EMBEDDING_PROVIDERS = new Set(['hashed', 'auto', 'null']);
      if (!VALID_EMBEDDING_PROVIDERS.has(codeIntel.embedding.provider)) {
        errors.push(`codeIntel.embedding.provider must be one of: ${[...VALID_EMBEDDING_PROVIDERS].join(', ')}.`);
      }
      const dimensions = codeIntel.embedding.dimensions;
      if (typeof dimensions !== 'number' || !Number.isInteger(dimensions) || dimensions <= 0 || dimensions > 4096) {
        errors.push('codeIntel.embedding.dimensions must be a positive integer <= 4096.');
      }
    }
    if (!isPlainObject(codeIntel.analogy)) {
      errors.push('codeIntel.analogy must be an object.');
    } else {
      pushBooleanError(errors, codeIntel.analogy.enabled, 'codeIntel.analogy.enabled');
      pushPositiveNumberError(errors, codeIntel.analogy.limit, 'codeIntel.analogy.limit');
    }
    if (!isPlainObject(codeIntel.cochange)) {
      errors.push('codeIntel.cochange must be an object.');
    } else {
      pushBooleanError(errors, codeIntel.cochange.enabled, 'codeIntel.cochange.enabled');
      pushPositiveNumberError(errors, codeIntel.cochange.maxCommits, 'codeIntel.cochange.maxCommits');
      pushPositiveNumberError(errors, codeIntel.cochange.minCount, 'codeIntel.cochange.minCount');
      pushPositiveNumberError(errors, codeIntel.cochange.timeoutMs, 'codeIntel.cochange.timeoutMs');
    }
    if (!isPlainObject(codeIntel.summaries)) {
      errors.push('codeIntel.summaries must be an object.');
    } else {
      pushBooleanError(errors, codeIntel.summaries.enabled, 'codeIntel.summaries.enabled');
      pushPositiveNumberError(errors, codeIntel.summaries.maxItems, 'codeIntel.summaries.maxItems');
    }
    if (!isPlainObject(codeIntel.graph)) {
      errors.push('codeIntel.graph must be an object.');
    } else {
      pushBooleanError(errors, codeIntel.graph.enabled, 'codeIntel.graph.enabled');
      const VALID_GRAPH_STORES = new Set(['json', 'scip', 'pdg', 'lsp', 'null']);
      if (!VALID_GRAPH_STORES.has(codeIntel.graph.store)) {
        errors.push(`codeIntel.graph.store must be one of: ${[...VALID_GRAPH_STORES].join(', ')}.`);
      }
    }
  }

  if (!isPlainObject(config.memoryV2)) {
    errors.push('memoryV2 must be an object.');
  } else {
    const memoryV2 = config.memoryV2;
    pushBooleanError(errors, memoryV2.enabled, 'memoryV2.enabled');
    pushBooleanError(errors, memoryV2.autoMigrate, 'memoryV2.autoMigrate');
    pushPositiveNumberError(errors, memoryV2.episodeTtlDays, 'memoryV2.episodeTtlDays');
    if (!isPlainObject(memoryV2.promotion)) {
      errors.push('memoryV2.promotion must be an object.');
    } else {
      pushBooleanError(errors, memoryV2.promotion.episodeToRuleRequiresApproval, 'memoryV2.promotion.episodeToRuleRequiresApproval');
    }
    if (!isPlainObject(memoryV2.recall)) {
      errors.push('memoryV2.recall must be an object.');
    } else {
      pushPositiveNumberError(errors, memoryV2.recall.maxRecords, 'memoryV2.recall.maxRecords');
    }
    // M06 rollout flags (SPEC §5 FR-001): stage enum per plane, boolean
    // killSwitch, string-array canaryProjects. All optional — absent means
    // 'off'/false/[] at read time; malformed stage → validation error AND
    // resolves 'off' (flags only reduce capability).
    for (const plane of ['eligibility', 'writer', 'index', 'decision']) {
      if (memoryV2[plane] === undefined) continue;
      if (!isPlainObject(memoryV2[plane])) {
        errors.push(`memoryV2.${plane} must be an object.`);
      } else {
        pushStageError(errors, memoryV2[plane], `memoryV2.${plane}`);
      }
    }
    if (memoryV2.killSwitch !== undefined) {
      pushBooleanError(errors, memoryV2.killSwitch, 'memoryV2.killSwitch');
    }
    if (memoryV2.canaryProjects !== undefined) {
      if (!Array.isArray(memoryV2.canaryProjects)
        || memoryV2.canaryProjects.some((entry) => typeof entry !== 'string')) {
        errors.push('memoryV2.canaryProjects must be an array of strings.');
      }
    }
  }

  if (!isPlainObject(config.memory)) {
    errors.push('memory must be an object.');
  } else {
    pushBooleanError(errors, config.memory.enabled, 'memory.enabled');
    pushBooleanError(errors, config.memory.progressiveRetrieval, 'memory.progressiveRetrieval');
    pushPositiveNumberError(errors, config.memory.maxInjectionTokens, 'memory.maxInjectionTokens');
    pushPositiveNumberError(errors, config.memory.archiveAfterDays, 'memory.archiveAfterDays');
    pushPositiveNumberError(errors, config.memory.maxSessions, 'memory.maxSessions');
    pushPositiveNumberError(errors, config.memory.maxArchivedSessions, 'memory.maxArchivedSessions');
    pushPositiveNumberError(errors, config.memory.maxPatternCandidates, 'memory.maxPatternCandidates');
    pushBooleanError(errors, config.memory.redactSecrets, 'memory.redactSecrets');
    if (config.memory.sources !== undefined
      && (!Array.isArray(config.memory.sources)
        || config.memory.sources.some((entry) => typeof entry !== 'string'))) {
      errors.push('memory.sources must be an array of relative .md paths.');
    }
    if (config.memory.writeGate !== undefined && !['strict', 'off', false].includes(config.memory.writeGate)) {
      errors.push('memory.writeGate must be "strict" or "off".');
    }
    if (config.memory.topics !== undefined) {
      if (!isPlainObject(config.memory.topics)) {
        errors.push('memory.topics must be an object.');
      } else {
        for (const key of ['recall', 'hint']) {
          if (config.memory.topics[key] !== undefined) pushBooleanError(errors, config.memory.topics[key], `memory.topics.${key}`);
        }
      }
    }
    // Optional recall lanes (3.5.5): absent = both off.
    const lanes = config.memory.recall;
    if (lanes !== undefined) {
      if (!isPlainObject(lanes)) {
        errors.push('memory.recall must be an object.');
      } else {
        if (lanes.vector !== undefined) {
          if (!isPlainObject(lanes.vector)) errors.push('memory.recall.vector must be an object.');
          else pushBooleanError(errors, lanes.vector.enabled, 'memory.recall.vector.enabled');
        }
        if (lanes.rerank !== undefined) {
          if (!isPlainObject(lanes.rerank)) errors.push('memory.recall.rerank must be an object.');
          else pushStageError(errors, lanes.rerank, 'memory.recall.rerank');
        }
      }
    }
  }

  if (!isPlainObject(config.validation)) {
    errors.push('validation must be an object.');
  } else {
    pushBooleanError(errors, config.validation.enabled, 'validation.enabled');
    pushBooleanError(errors, config.validation.autoRetry, 'validation.autoRetry');
    pushPositiveNumberError(errors, config.validation.maxRetries, 'validation.maxRetries');
    pushPositiveNumberError(errors, config.validation.confidenceThreshold, 'validation.confidenceThreshold');
  }

  if (!isPlainObject(config.safePatch)) {
    errors.push('safePatch must be an object.');
  } else {
    pushBooleanError(errors, config.safePatch.enabled, 'safePatch.enabled');
    pushBooleanError(errors, config.safePatch.strictSharedRisk, 'safePatch.strictSharedRisk');
    pushBooleanError(errors, config.safePatch.advisoryOnly, 'safePatch.advisoryOnly');
    pushPositiveNumberError(errors, config.safePatch.largeFileLineThreshold, 'safePatch.largeFileLineThreshold');
    pushPositiveNumberError(errors, config.safePatch.largeFileByteThreshold, 'safePatch.largeFileByteThreshold');
    pushBooleanError(errors, config.safePatch.backupEnabled, 'safePatch.backupEnabled');
    pushPositiveNumberError(errors, config.safePatch.backupRetentionDays, 'safePatch.backupRetentionDays');
    pushPositiveNumberError(errors, config.safePatch.deltaMaxChangedLines, 'safePatch.deltaMaxChangedLines');
    pushPositiveNumberError(errors, config.safePatch.deltaMaxHunks, 'safePatch.deltaMaxHunks');
    pushPositiveNumberError(errors, config.safePatch.deltaMaxDiffCells, 'safePatch.deltaMaxDiffCells');
  }

  // learning is optional-present: absent → valid (old configs); present but
  // not an object → error. Per-key checks apply only when the sub-object
  // exists, so partial learning blocks stay valid via defaults merge.
  if (config.learning !== undefined) {
    if (!isPlainObject(config.learning)) {
      errors.push('learning must be an object.');
    } else {
      const learning = config.learning;
      if (learning.feedback !== undefined) {
        if (!isPlainObject(learning.feedback)) {
          errors.push('learning.feedback must be an object.');
        } else {
          pushBooleanError(errors, learning.feedback.enabled, 'learning.feedback.enabled');
          pushPositiveNumberError(errors, learning.feedback.maxEvents, 'learning.feedback.maxEvents');
        }
      }
      if (learning.proposals !== undefined) {
        if (!isPlainObject(learning.proposals)) {
          errors.push('learning.proposals must be an object.');
        } else {
          pushPositiveNumberError(errors, learning.proposals.minCount, 'learning.proposals.minCount');
          pushPositiveNumberError(errors, learning.proposals.minSessions, 'learning.proposals.minSessions');
        }
      }
      if (learning.episodes !== undefined) {
        if (!isPlainObject(learning.episodes)) {
          errors.push('learning.episodes must be an object.');
        } else {
          pushBooleanError(errors, learning.episodes.autoWrite, 'learning.episodes.autoWrite');
        }
      }
      if (learning.tuning !== undefined) {
        if (!isPlainObject(learning.tuning)) {
          errors.push('learning.tuning must be an object.');
        } else {
          pushBooleanError(errors, learning.tuning.enabled, 'learning.tuning.enabled');
          const VALID_APPLY_MODES = new Set(['auto', 'manual', 'off']);
          if (!VALID_APPLY_MODES.has(learning.tuning.applyMode)) {
            errors.push(`learning.tuning.applyMode must be one of: ${[...VALID_APPLY_MODES].join(', ')}.`);
          }
        }
      }
      if (learning.selfImprove !== undefined) {
        if (!isPlainObject(learning.selfImprove)) {
          errors.push('learning.selfImprove must be an object.');
        } else {
          pushBooleanError(errors, learning.selfImprove.enabled, 'learning.selfImprove.enabled');
          pushBooleanError(errors, learning.selfImprove.codeProposals, 'learning.selfImprove.codeProposals');
          pushBooleanError(errors, learning.selfImprove.codeProposalsCommit, 'learning.selfImprove.codeProposalsCommit');
        }
      }
    }
  }

  if (config.solReview !== undefined) {
    if (!isPlainObject(config.solReview)) {
      errors.push('solReview must be an object.');
    } else {
      pushBooleanError(errors, config.solReview.enabled, 'solReview.enabled');
      pushNonEmptyStringError(errors, config.solReview.reviewerModel, 'solReview.reviewerModel');
      pushNonEmptyStringError(errors, config.solReview.effort, 'solReview.effort');
      pushPositiveNumberError(errors, config.solReview.timeoutMs, 'solReview.timeoutMs');
      if (config.solReview.maxRounds !== undefined && !(Number.isInteger(config.solReview.maxRounds) && config.solReview.maxRounds > 0)) errors.push('solReview.maxRounds must be a positive integer.');
      if (!isPlainObject(config.solReview.plugin)) {
        errors.push('solReview.plugin must be an object.');
      } else {
        pushBooleanError(errors, config.solReview.plugin.autoInstall, 'solReview.plugin.autoInstall');
      }
      const adv = config.solReview.advisor;
      if (adv !== undefined) {
        if (!isPlainObject(adv)) {
          errors.push('solReview.advisor must be an object.');
        } else {
          if (adv.enabled !== undefined) pushBooleanError(errors, adv.enabled, 'solReview.advisor.enabled');
          if (adv.repoAccess !== undefined) pushBooleanError(errors, adv.repoAccess, 'solReview.advisor.repoAccess');
          if (adv.autoHint !== undefined) pushBooleanError(errors, adv.autoHint, 'solReview.advisor.autoHint');
          for (const k of ['timeoutMs', 'maxCallsPerTask', 'maxNotes']) {
            if (adv[k] !== undefined) pushPositiveNumberError(errors, adv[k], `solReview.advisor.${k}`);
          }
          if (adv.effort !== undefined) pushNonEmptyStringError(errors, adv.effort, 'solReview.advisor.effort');
        }
      }
    }
  }

  if (!isPlainObject(config.subagents)) {
    errors.push('subagents must be an object.');
  } else {
    pushBooleanError(errors, config.subagents.enabled, 'subagents.enabled');
    pushNonEmptyStringError(errors, config.subagents.smallTaskModel, 'subagents.smallTaskModel');
    pushNonEmptyStringError(errors, config.subagents.smallTaskAgent, 'subagents.smallTaskAgent');
    if (!Array.isArray(config.subagents.smallTaskUseCases)) {
      errors.push('subagents.smallTaskUseCases must be an array.');
    }
    if (!Array.isArray(config.subagents.keepMainModelFor)) {
      errors.push('subagents.keepMainModelFor must be an array.');
    }
    if (!isPlainObject(config.subagents.decisionPolicy)) {
      errors.push('subagents.decisionPolicy must be an object.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

// OpenCode was removed as an adapter this cycle. Stale 'opencode' values inside
// validated agent lists/keys are stripped with a steer warning — never a hard-fail —
// so an old config.json still loads instead of falling back to defaults.
function normalizeLegacyOpencodeEntries(config) {
  const warned = { value: false };
  const warnOnce = () => {
    if (!warned.value) {
      console.warn(`[UKit] Removed stale 'opencode' agent entries from UKit runtime config — OpenCode is no longer supported.`);
      warned.value = true;
    }
  };

  if (isPlainObject(config) && config.agent === 'opencode') {
    warnOnce();
    config.agent = 'claude-code';
  }

  if (isPlainObject(config) && Array.isArray(config.agents) && config.agents.includes('opencode')) {
    warnOnce();
    config.agents = config.agents.filter((agent) => agent !== 'opencode');
  }

  const targets = config?.compact?.agentContext?.targets;
  if (isPlainObject(targets) && 'opencode' in targets) {
    warnOnce();
    delete targets.opencode;
  }

  return config;
}

export async function inspectRuntimeConfig(projectRoot, { homeDir } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  let exists = false;
  let rawConfig = null;
  let parseError = null;

  try {
    const raw = await fs.readFile(runtimePaths.configPath, 'utf8');
    exists = true;
    rawConfig = parseHostJson(raw);
    // `null` or a list parses, but every setting in it is silently ignored.
    if (rawConfig === null || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
      parseError = 'not a JSON object';
      rawConfig = null;
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      exists = true;
      parseError = error?.message ?? String(error);
    }
  }

  const user = await readUserConfig(homeDir);
  const userLayer = user.parseError ? null : stripProjectManagedKeys(user.rawConfig);
  const mergedRaw = await mergeTunedOverlay(projectRoot, mergeObjects(userLayer ?? {}, rawConfig ?? {}));

  const config = normalizeLegacyOpencodeEntries(buildDefaultRuntimeConfig(mergedRaw));
  const validation = validateRuntimeConfig(config);
  const errors = [
    ...(parseError ? [`config.json parse error: ${parseError}`] : []),
    ...validation.errors,
  ];

  return {
    exists,
    rawConfig,
    config,
    parseError,
    valid: exists && !parseError && validation.valid,
    errors,
    user: { exists: user.exists, parseError: user.parseError },
  };
}

// One command loads the config many times; the same complaint about the same project is printed once per process.
const warnedInvalidConfig = new Set();

export async function loadRuntimeConfig(projectRoot, { homeDir } = {}) {
  const inspection = await inspectRuntimeConfig(projectRoot, { homeDir });
  if (inspection.errors.length > 0) {
    const message = `[UKit] Invalid UKit runtime config: ${inspection.errors.join('; ')}`;
    const key = `${projectRoot}\0${homeDir ?? ''}\0${message}`;
    if (!warnedInvalidConfig.has(key)) {
      warnedInvalidConfig.add(key);
      console.warn(message);
    }
    return buildDefaultRuntimeConfig();
  }
  return inspection.config;
}
