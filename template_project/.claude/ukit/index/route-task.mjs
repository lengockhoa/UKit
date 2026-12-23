#!/usr/bin/env node
import { semanticContractIdentity, ordersAdditiveChange, isStandingPolicyPrompt } from './publication-intent.mjs';
import fs from 'node:fs/promises';
// `fsSync` aliases the SAME fs module — used ONLY by the process.on('exit')
// audit-sidecar fold below (event loop is gone; async cannot run) and by the
// module-bottom direct-CLI check. Normal-path fs stays async.
import * as fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolveAcceptPolicy } from './decision-accept.mjs';
import { applyRouteDecisionAccept, writeAcceptCachedResult, hasAcceptCachedResult, buildAcceptBatch, observeAcceptController, ACCEPT_KEY } from './decision-accept-route.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as indexCore from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';
import { ROUTE_CATALOG, listCustomSkillIds, loadCustomSkillEntries } from './route-catalog.mjs';
import { deriveVerificationPlan, nestedCargoFingerprintEntries } from './verification-plan.mjs';
import { normalizeSkillList } from './lib/skill-tombstones.mjs';
import { buildTierLane, classifyModelTier, resolveMainTier } from './tier-lane.mjs';
// Public surface unchanged for tests and callers that import the lane helpers from the route CLI.
export { buildTierLane, classifyModelTier, resolveMainTier };
import { detectUnicGateway } from './unic-gateway.mjs';
import { withAsyncLock } from '../runtime/async-lock.mjs';
import { recordDispatchFromAudit } from '../runtime/dispatch-record.mjs';
import { appendDecisionReceipt, readExecutionLedger, recordLedgerEvent, rotateAppendLogSync } from '../runtime/execution-ledger.mjs';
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
import { recallForHook, redactRecallDocs, renderMarkdownDoc } from '../runtime/memory-recall.mjs';
import { withValidity, staleSuffix } from '../runtime/memory-validity.mjs';
import {
  ROUTE_VERSION,
  ROUTE_CONTRACT_VERSION,
  ROUTE_SCHEMA_STAGES,
  ROUTE_INTENT_KINDS,
  ROUTE_MUTABILITIES,
  ROUTE_RIGOR_LEVELS,
  ROUTE_MODEL_TIERS,
  ROUTE_RISK_FLOORS,
  ROUTE_RISK_REASON_CODES,
  ROUTE_EXECUTION_MODES,
  ROUTE_EFFORTS,
  resolveRouteSchemaStage,
  resolveRouteStage,
  resolveResumableRunStage,
  resolveDecisionPlaneStage,
  resolveDecisionFamilyStage,
  buildExecutionContract,
  buildExecutionPlan,
  stampPlanRouting,
  resolveModelTier,
  isSharedImpactFile,
  deriveRiskFloor,
  formatRiskFloorSegment,
  deriveCeremonyLimits,
  formatLimitsSegment,
  deriveFastPath,
  formatFastPathSegment,
  isDeliveryOnlyRequest,
  buildCompletionState,
  buildResolvedRouteFields,
  validateResolvedRoute,
  compactResolvedRoute,
  resumableTaskBoundary,
  buildShadowDecisionQuestions,
  ROUTE_SHADOW_QUESTIONS,
  deriveRouteFields,
} from './route-resolver.mjs';
import { applyMeasuredTier, loadTierMap } from './tier-selection.mjs';
import { resolvePlaybookRoute, loadRegistry, deriveRouteOrchestrationSignals, readPlaybookBody as readRegistryPlaybookBody } from './playbook-registry.mjs';
import { extractHistorySignalsAsync } from './session-history-extractor.mjs';
import { foldLaneText, hasMechanicalEditCue, hasUnknownCauseCue, hasFailureSymptomCue, hasImpactAnalysisCue, hasReleaseOrderCue } from './lane-signals.mjs';
import { carryProgress, buildDecompositionPlan, estimateContextWindow, MIN_AUTO_SPLIT_CONFIDENCE } from '../runtime/context-budget-policy.mjs';
import {
  applyFixLoopEscalation,
  isFixLoopEscalationDue,
} from './fix-loop-escalation.mjs';

// TASK-004 (BL-006): the derivation primitives this file used to carry inline now
// live in route-resolver.mjs — the same module skill-router.sh imports, so both
// router surfaces compute identical fields. Exported names stay identical via
// re-export (tests and the Codex instruction path import them from here).
export {
  ROUTE_VERSION,
  ROUTE_CONTRACT_VERSION,
  ROUTE_SCHEMA_STAGES,
  ROUTE_INTENT_KINDS,
  ROUTE_MUTABILITIES,
  ROUTE_RIGOR_LEVELS,
  ROUTE_MODEL_TIERS,
  ROUTE_RISK_FLOORS,
  ROUTE_RISK_REASON_CODES,
  ROUTE_EXECUTION_MODES,
  ROUTE_EFFORTS,
  resolveRouteSchemaStage,
  resolveRouteStage,
  resolveResumableRunStage,
  resolveDecisionPlaneStage,
  resolveDecisionFamilyStage,
  buildExecutionContract,
  resolveModelTier,
  isSharedImpactFile,
  deriveRiskFloor,
  formatRiskFloorSegment,
  deriveCeremonyLimits,
  formatLimitsSegment,
  deriveFastPath,
  formatFastPathSegment,
  isDeliveryOnlyRequest,
  buildCompletionState,
  buildResolvedRouteFields,
  validateResolvedRoute,
  compactResolvedRoute,
  resumableTaskBoundary,
  buildShadowDecisionQuestions,
  ROUTE_SHADOW_QUESTIONS,
  deriveRouteFields,
};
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

export function deriveContextDocs({ taskType = null, intentMode = null } = {}) {
  const docs = [
    ...(CONTEXT_LAYER_DOCS.taskTypes[taskType] ?? []),
    ...(CONTEXT_LAYER_DOCS.intents[intentMode] ?? []),
  ];
  return unique(docs).slice(0, CONTEXT_DOCS_MAX);
}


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
5. Work the lead list until it is empty: name the root cause as a searchable
   pattern; search callers, sibling paths and the shared helper/contract in one
   parallel read-only batch — each match is a lead. Same cause → fix it
   (one edit at a time), add leads the fix exposes; never ask "sửa luôn không?".
   Other cause met on the way, behaviour stated by code/tests/docs, local fix →
   fix + report it with its impact (crash, hang, wrong data); crash/hang with
   unstated output → smallest guard, named as an assumption; other product
   choices or irreversible steps → report with options. No repo-wide scan. Rerun
   repro + affected tests once, after the last edit — an in-scope failure
   reopens the list; "not verified" on a reachable path = not done. Before
   replying, do what you'd recommend and can safely do now (fix a test command
   you worked around); leave only owner-only items.
6. Keep the rejected hypotheses — one line each, why ruled out. When rejections on
   this same defect cross the fix-loop threshold, stop retrying this lane —
   escalate to runtime-forensics (live symptom) or a deeper debug/verify lane.
Tests: the regression test joins a focused file with budget left (or a new
one), reuses its fixtures, and tears down anything it builds.
Reply: what was broken, root cause, fix, every same-cause path fixed, how verified —
paste failing-then-passing repro output verbatim; open decisions with evidence.
Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.`,
  'feature-implementation': `You own this task. Normalize the goal, build, verify.
If the user says "new task", re-route — do not treat the message as the next step.
1. State the done condition as a checkable predicate before writing code: what
   the user can do afterwards (their need, not just the words).
2. Find the established analog — follow it unless you name why it does not fit.
   (Skippable only when you can name why no analog exists.)
3. Name the data shape and its organizing structure before writing logic.
4. Implement the smallest change satisfying the predicate.
5. Verify against the predicate on the real artifact — not "it compiles";
   record the evidence it now holds.
6. Widen once: check the impact surface the route named; a defect found there
   (intended behaviour already stated, local reversible fix) is fixed + verified now and any
   lead that fix exposes is followed — no repo-wide scan. Rerun the affected tests
   after the last edit; a product decision or irreversible step is reported.
   End to end: the ask's goal must work for the user, not one layer. A new
   field/view/endpoint goes on every layer a sibling reaches (DB/migration,
   API, types, UI column/form, export, tests) — an FE field that must save
   needs its BE + DB too; no precedent → recommend, never guess.
Reference reuse: an ask naming an existing surface ("like the Customer page",
"giống trang X") → read it first and mirror its structure; it defines done.
Reuse-first: an ask naming an existing function/helper/pattern ("dùng hàm có
sẵn") → reuse it, extend or wrap before new logic; name the reuse.
Clone/exact copy ("nhân bản X", "y chang", QAS→PRD) → list every source item
first (files, migrations; DB tables/columns/indexes/functions/views, live when
reachable), build all, diff vs source, close each gap before replying.
Tests: plan category, case count, focused files within budget, fixture
teardown, data isolated before import (testing-quality); full suite via
test-batches.mjs run.
Reply: what changed, the result the user gets (shown working), the evidence,
what their goal still lacks → a concrete recommendation.
Ask the human only for irreversible writes, a real preference call or a dead
end. Else: do it, report it.`,
});

// Lane → policy (§2.2). tiny-fix/local-fix stay lean (Fast Path); review-release and
// informational carry no policy.
export const WORKFLOW_POLICY_BY_MODE = Object.freeze({
  'find-cause': 'bug-fix',
  'local-build': 'feature-implementation',
  'shared-edit': 'feature-implementation',
  'map-impact': 'feature-implementation',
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

// V5-06 #207: the resolved playbook (and the body printed with the route) depends on which
// project/user playbook files exist, so a cached route must not outlive an added, edited or removed
// playbook. Bounded: one readdir + one stat per markdown file of the two editable tiers (builtin
// playbooks ship with the package and change only with an install, which refreshes the index).
async function playbookTierFingerprint(rootDir, { maxEntries = 64 } = {}) {
  const tiers = [path.join(path.resolve(rootDir), '.ukit', 'playbooks'), path.join(os.homedir(), '.ukit', 'playbooks')];
  const out = [];
  for (const dir of tiers) {
    let names;
    try { names = (await fs.readdir(dir)).filter((n) => /\.md$/i.test(n)).sort().slice(0, maxEntries); } catch { out.push(null); continue; }
    const files = [];
    for (const name of names) files.push([name, statFingerprintTuple(await statOrNothing(path.join(dir, name)))]);
    out.push(files);
  }
  return out;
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
  // Custom skills with `triggers:` are routable, so their files belong in the cache key.
  if (!payload.ioBudgetExhausted && !budget.expired()) {
    const customIds = await countRouteIo(budget, listCustomSkillIds(absoluteRoot, ROUTE_CATALOG.map((entry) => entry.id)));
    for (const id of customIds) {
      if (scanReads() >= DEFAULT_ROUTE_IO_BUDGET) {
        payload.ioBudgetExhausted = true;
        break;
      }
      const rel = `.claude/skills/${id}/SKILL.md`;
      const stat = await countRouteIo(budget, statOrNothing(path.join(absoluteRoot, rel)));
      payload.skills.push({ path: rel, ...statFingerprintTuple(stat) });
    }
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

  if (!payload.ioBudgetExhausted && !budget.expired()) {
    payload.playbooks = await countRouteIo(budget, playbookTierFingerprint(absoluteRoot));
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
  delete state.taskInstanceId;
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
    taskInstanceId: input.taskInstanceId || undefined,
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
  const normalizedInput = { ...input, rootDir: absoluteRoot, taskInstanceId: input.taskInstanceId || `task-${crypto.randomBytes(16).toString('hex')}` };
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
    return { ...state, taskInstanceId: normalizedInput.taskInstanceId || state.taskInstanceId || `task-${crypto.randomBytes(16).toString('hex')}`, cacheHit: routeMeta.cacheHit, routeMeta };
  };
  const reduce = (reason) => finish(
    buildReducedRouteState({ input: normalizedInput, reason }),
    { reduced: true, reason },
  );

  // Mode-only entry (mission dispatch lane): the caller needs just executionMode, so skip the hot-cache
  // fingerprint scan, vision probe (spawns a child), code-index freshness/refresh (git ls-files) and
  // the finalize pipeline. executionMode is fixed in prepareTaskRoute, before any of those run.
  if (input.modeOnly === true) {
    const prepared = await prepareTaskRoute({
      rootDir: absoluteRoot,
      promptText: normalizedInput.promptText,
      commandText: normalizedInput.commandText,
      targetFile: normalizedInput.targetFile,
      taskType: normalizedInput.taskType,
      adapter: normalizedInput.adapter,
      lastExplicitUserPromptText: normalizedInput.lastExplicitUserPromptText,
      commandNamespace: normalizedInput.commandNamespace,
      skipVision: true,
    });
    return finish({ routeSummary: { executionMode: prepared.routingContext?.executionMode ?? null, activeSkillIds: prepared.activeSkills.map((x) => x?.id).filter(Boolean) } });
  }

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
    playbookTiers: await playbookTierFingerprint(absoluteRoot),
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? null,
    activeSkills: preparedRoute.activeSkills,
    routingContext: preparedRoute.routingContext,
    previousContextSnapshot,
    recentOutputSnapshot,
    autonomyLevel: resolveAutonomyLevel(escalationConfig),
  });
  // BL-013: bounded history signals from the caller-supplied transcript
  // pointer (input.transcriptPath / UKIT_TRANSCRIPT_PATH). Degrades to the
  // zeroed struct when absent — never throws, never extends the budget.
  const historySignals = await extractHistorySignalsAsync({
    transcriptPath: normalizedInput.transcriptPath
      ?? process.env.UKIT_TRANSCRIPT_PATH
      ?? null,
    routeFingerprint: normalizedInput.routeFingerprint ?? null,
    requestKey,
  });
  const helperCacheSnapshot = await readHelperCacheSnapshot({
    rootDir: absoluteRoot,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? '',
    routingContext: preparedRoute.routingContext,
    useIndexedContext,
    autonomyLevel: resolveAutonomyLevel(escalationConfig),
  });
  const route = await finalizeTaskRoute({
    rootDir: absoluteRoot,
    commandNamespace: normalizedInput.commandNamespace,
    preparedRoute,
    projectVerification,
    cachedContextResult: helperCacheSnapshot.contextResult,
    transcriptPath: normalizedInput.transcriptPath ?? process.env.UKIT_TRANSCRIPT_PATH ?? null,
    cachedVerificationPlan: helperCacheSnapshot.verificationPlan,
    useIndexedContext,
    previousContextSnapshot,
    recentOutputSnapshot,
    previousRouteSummary: normalizedInput.previousRouteSummary ?? null,
    escalationConfig,
    sessionId: normalizedInput.sessionId ?? null,
    // BL-018: caller-injected seams — the in-process entry accepts a prior
    // emission (exhaustion check) and a stubbed decision/registrar for tests.
    escalationDecision: normalizedInput.escalationDecision ?? null,
    // C89 TASK-005: typed delegation-advice consult seam (same {ask,
    // appendReceipt, override} contract as src deriveTaskRoute).
    roleAdviceDecision: normalizedInput.roleAdviceDecision ?? null,
    sessionId: normalizedInput.sessionId ?? null,
    indexGeneratedAtMs,
    historySignals,
  });
  const sharedState = createSharedRouteState({
    route,
    source: 'task-route',
    requestKey,
    indexGeneratedAtMs,
    sessionId: normalizedInput.sessionId ?? null,
    taskInstanceId: normalizedInput.taskInstanceId || undefined,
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

const TASK_INSTANCE_ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/;
// The prompt hook owns turn boundaries: every real user turn writes a fresh state (new id) with one of
// these sources before the model can run this CLI. A CLI-only environment (Codex: "invoked by
// instruction") has no such boundary, so there an identical prompt is a REPEATED request and mints a new id.
const HOOK_STATE_SOURCES = ['skill-router', 'skill-router-provisional'];

// @decision-point task.instance-id-ownership — deterministic reuse-vs-mint ownership decision (the
// task boundary every evidence receipt is filtered by); regression: tests/index/taskIdentityContinuity.test.js.
/**
 * Same task => same id; genuinely new task => fresh id. Returns { id, origin }.
 *
 * An id is reused only from a previous state (already session-filtered by main()) that provably belongs
 * to the SAME hook-owned turn: it was written by the hook, or by this CLI refreshing that hook turn
 * (taskIdOrigin 'hook'), AND the prompt is identical (or the refresh is prompt-less: tool command / target
 * only, routed from the stored explicit prompt). The origin ends at a continue phrase, a different prompt,
 * or any state the hook did not own, so a repeated request still mints a new id and unrelated evidence
 * stays rejected. An explicit --task-instance-id is honored when well-formed.
 */
// Shape of a pre-v4 Stop completion-gate message (the gate no longer emits one). Shape only: a
// match is treated as an inert legacy echo, never as a new owner request or as trusted provenance.
const GATE_CONTINUATION_PREFIX = /^UKit completion gate:/;
// observed=/unmet=/cover= are optional so text from any older runtime still matches.
const GATE_CONTINUATION_DIAGNOSTICS = /\s\[task=\S+ contract=\S+ accepted-count=\d+ rejected=[^\]\s]*(?:\sobserved=[^\]\s]*)?(?:\sunmet=[^\]\s]*)?(?:\scover=\d+\/\d+)?\]\s*$/;
export function isCompletionGateContinuationText(text) {
  const value = String(text ?? '').trim();
  if (!value || value.length > 2000) return false;
  return GATE_CONTINUATION_PREFIX.test(value) && GATE_CONTINUATION_DIAGNOSTICS.test(value);
}

// Guidance-only supplement (hook mirror): order-free note on open work appends to the same task;
// anything not provably order-free mints fresh. Regression: tests/hooks/guidanceSupplementBinding.test.js.
const GUIDANCE_MAX_CHARS = 2000;
const GUIDANCE_LOOKUP_ORDER = /\b(?:audit|inspect|review|analy[sz]e|explain|read|investigate|debug|forensic|check|status|report|show|summari[sz]e|result|results|translate|compare|kiem tra|phan tich|dieu tra|trang thai|ket qua|bao cao|tim hieu|dich|so sanh)\b/;
// Linkage: the note must presuppose in-flight work; framing alone never binds.
const GUIDANCE_LINKAGE = /\b(?:this|current|in-flight|ongoing|active)\s+(?:task|work|change|scope|one)\b|\bthis\s+one\b|\bthay doi thuc te\b|\bactual changes\b|\bban sua\b|\bviec dang lam\b|\bdang lam\b|\bhien tai\b|\bsau audit\b|\bafter audit\b|\b(?:thay doi|viec|task|lan|cong viec)\s+nay\b/;
// Shared mutation vocabulary (= hook MUT_VERBS).
const GUIDANCE_MUTATION_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh';
const GUIDANCE_MUTATION_VERB = new RegExp(`\\b(?:${GUIDANCE_MUTATION_VERBS})\\b`);
// Noun-framed "thay đổi" is a measurement, not the imperative; the frame must sit immediately before.
const GUIDANCE_NOUN_FRAME_CHANGE = /\b(?:theo|sau|khoi luong|so luong|quy mo|volume|amount|scope|pham vi)\s+thay doi\b/g;
// Framing (raw text): needs policy evidence (version, policy/release noun, preservation verb, negation).
const GUIDANCE_FRAME = /(?:\d+\.\d+)|\b(?:guidance|policy|release|publish|patch|minor|major|breaking|scope|version|keep|remains?|stays?|preserve|unchanged|giu|bao toan|phien ban|phat hanh|khong|dung|chua|do not|does not|don't|cannot|must not)\b/;
// Questions are answer-only turns.
const GUIDANCE_QUESTION = /\?|^(?:what|which|when|who|whom|whose|how|why|where|is|are|am|do|does|did|can|could|should|would|will|shall|may|co|ai|gi|sao|nao|the nao|khi nao)\b/;
// Order vocabularies are named once; residue predicates and the temporal head share them.
const GUIDANCE_ANY_ORDER_VERBS = 'bump|upgrade|downgrade|publish|deploy|nang\\s+cap';
const GUIDANCE_LEADING_ORDER_VERBS = 'bump|upgrade|downgrade|nang(?:\\s+cap)?|ha|giam|raise|publish|deploy|ship|release|phat\\s+hanh|update|cap\\s+nhat';
const GUIDANCE_ANY_ORDER = new RegExp(`\\b(?:${GUIDANCE_ANY_ORDER_VERBS})\\b`);
// A residue opening with a version/imperative verb is a direct order.
const GUIDANCE_LEADING_ORDER = new RegExp(`^\\s*(?:please\\s+)?(?:${GUIDANCE_LEADING_ORDER_VERBS})\\b`);
// Start-anchored order head of a temporal reference (full vocabulary); LOOKUP verbs stay absent.
const GUIDANCE_TEMPORAL_ORDER_HEAD = new RegExp(`^(?:sau|after)\\s+(?:${GUIDANCE_MUTATION_VERBS}|${GUIDANCE_ANY_ORDER_VERBS}|${GUIDANCE_LEADING_ORDER_VERBS})\\b`);
// Execution tail: sau/after + optional đó/that/thì/then + an order verb. Checked before reference removal.
const GUIDANCE_TEMPORAL_EXECUTION = new RegExp(`\\b(?:sau|after)\\s+(?:(?:do|that)[\\s,:;]+)?(?:(?:thi|then)[\\s,:;]+)?(?:please\\s+)?(?:${GUIDANCE_MUTATION_VERBS}|${GUIDANCE_ANY_ORDER_VERBS}|${GUIDANCE_LEADING_ORDER_VERBS})\\b`);
// Short conditional version-policy supplement: consequent uses only glue words; else fails closed.
const SHORT_POLICY_MAX_CHARS = 120;
const SHORT_POLICY_MARKER = /\b(?:neu|if|khi|when)\b/;
const SHORT_POLICY_CLAUSE_SPLIT = /[;\n]|\.(?!\d)/;
// The conditional strip hides the head, so the head is checked against the full vocabulary.
const CONDITION_HEAD_ORDER = new RegExp(`\\b(?:${GUIDANCE_MUTATION_VERBS}|publish|release|push|commit|bump|upgrade|downgrade)\\b`);
// Noun/policy frames strip from the head only; subject+verb ("bạn sửa config") never strips.
const CONDITION_HEAD_NOUN_FRAME = /\b(?:(?:vai|mot|may|nhung|cac|hai|ba|bon|nam|\d+)\s+ban|(?:the|an?|this))\s+(?:sua|cap\s+nhat|fix|update|change|run|add)\b|\b(?:update|cap\s+nhat)\s+nhieu\b(?=\s*(?:thi|then|[,.;:]|$))|\bthay\s+doi\s+(?:lon|nho)\b(?=\s*(?:thi|then|[,.;:]|$))/g;
// A slash compound is neutral only inside one local nominal chain; otherwise it fails closed.
const GUIDANCE_COMPOUND_NOUN = /\b[a-z]+\/[a-z]+\b/g;
const GUIDANCE_COMPOUND_WORK_AREA = /\b(?:neu|if|khi|when)\b[^.!?\n]*(?:\bchanges\b|\bthay\s+doi\b)[^.!?\n]*\b(?:lon|nho|nhieu)\b\s*:\s*hoan\s+thien\s+(?:dang\s+ke\s+)?$/;
const guidanceCompoundOrKeep = (compound, offset, text) => {
  const separator = compound.indexOf('/');
  if (GUIDANCE_MUTATION_VERB.test(compound.slice(0, separator)) && GUIDANCE_MUTATION_VERB.test(compound.slice(separator + 1))) return compound;
  const construction = GUIDANCE_COMPOUND_WORK_AREA.exec(text.slice(0, offset));
  if (!construction || /\b(?:thi|then)\b/.test(construction[0]) || !/^\s*(?:$|[,.;:)\n])/.test(text.slice(offset + compound.length))) return compound;
  return ' ';
};
const CONDITION_HEAD_SPAN = /\b(?:if|neu)\s+[^.,;:\n]*?(?:\b(?:thi|then)\b|(?=[.,;:\n]|$))/g;
const SHORT_POLICY_TERMINATOR = /\b(?:thi|then)\b|[,;]|\.(?!\d)/;
const SHORT_POLICY_GLUE = /\b(?:go|to|len|make|bump|use|dung|switch|move|up)\b/;
const SHORT_POLICY_VERSION_TEST = /\d+\.(?:\d+|x)/;
const SHORT_POLICY_VERSION_ALL = /\b(?:ban\s+|version\s+)?\d+\.(?:\d+|x)(?:\.\d+)?\b/g;
const SHORT_POLICY_CONDITION_ORDER = /\b(?:publish|deploy|release|push|commit|ship|bump|upgrade|sua|edit|fix|change|config)\b/;
// 'update' is not bare-allowlisted; it survives only via the magnitude frame strip.
const SHORT_POLICY_ALLOWED = new Set(['neu', 'khi', 'if', 'when', 'thi', 'then', 'can', 'need', 'needs', 'needed', 'updates', 'nhieu', 'many', 'it', 'this', 'grows', 'thay', 'doi', 'lon', 'big', 'len', 'go', 'to', 'make', 'bump', 'use', 'dung', 'switch', 'move', 'up', 'only', 'cu', 'luon', 'nhe', 'ban', 'minor', 'patch']);
export function shortVersionPolicyText(folded) {
  if (folded.length > SHORT_POLICY_MAX_CHARS) return false;
  // Clause structure: every clause must itself be conditional. An unconditional clause
  // ("Update this.", "Bump to 3.5;") is a direct order even when a later clause is a condition.
  const clauses = folded.split(SHORT_POLICY_CLAUSE_SPLIT).map((clause) => clause.trim()).filter(Boolean);
  if (clauses.some((clause) => !SHORT_POLICY_MARKER.test(clause))) return false;
  const marker = SHORT_POLICY_MARKER.exec(folded);
  if (!marker) return false;
  const tail = folded.slice(marker.index + marker[0].length);
  const term = SHORT_POLICY_TERMINATOR.exec(tail);
  let consequent;
  if (term) consequent = tail.slice(term.index + term[0].length);
  else if (marker.index > 0) consequent = folded.slice(0, marker.index);
  else {
    const glue = SHORT_POLICY_GLUE.exec(tail);
    if (!glue) return false;
    // The skipped condition span must not carry an order verb ("if you publish, go to 3.5").
    if (SHORT_POLICY_CONDITION_ORDER.test(tail.slice(0, glue.index))) return false;
    consequent = tail.slice(glue.index);
  }
  if (!SHORT_POLICY_VERSION_TEST.test(consequent)) return false;
  // Judge the WHOLE sentence, not only the consequent ("Publish 3.4.70 now. ..." is an
  // order); magnitude noun frames (update nhiều / thay đổi lớn) are stripped first.
  const words = folded.replace(SHORT_POLICY_VERSION_ALL, ' ').replace(CONDITION_HEAD_NOUN_FRAME, ' ').split(/[^a-z]+/).filter(Boolean);
  return words.every((word) => SHORT_POLICY_ALLOWED.has(word));
}

export function isGuidanceOnlySupplementText(text) {
  const value = String(text ?? '').trim();
  if (!value || value.length > GUIDANCE_MAX_CHARS) return false;
  if (GATE_CONTINUATION_PREFIX.test(value)) return false;
  const folded = value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  if (/^(?:hi|hello|hey|ok|okay|thanks|thank you|cam on|chao|alo)\b[\s,!.]*$/.test(folded)) return false;
  if (GUIDANCE_QUESTION.test(folded)) return false;
  // A short conditional version-policy note is self-describing (its consequent allowlist is
  // the order check) and needs no linkage phrase; everything else takes the gated path.
  if (shortVersionPolicyText(folded)) return true;
  if (!GUIDANCE_FRAME.test(folded)) return false;
  if (!GUIDANCE_LINKAGE.test(folded)) return false;
  // Compound nouns (create/coverage) stripped so head check + residue see names, not verbs;
  // execution compounds (implement/apply) survive the strip and reach the order checks.
  const probe = folded.replace(GUIDANCE_NOUN_FRAME_CHANGE, ' changes ').replace(GUIDANCE_COMPOUND_NOUN, guidanceCompoundOrKeep);
  // Conditional HEADS run against the COMPLETE supported vocabulary before the conditional
  // strip below removes them; noun frames are stripped from the HEAD text only.
  for (const head of probe.match(CONDITION_HEAD_SPAN) || []) {
    if (CONDITION_HEAD_ORDER.test(head.replace(CONDITION_HEAD_NOUN_FRAME, ' '))) return false;
  }
  // Quoted context and nonexecuting negations are neutralized FIRST, so a quoted or
  // negated "after release" never reaches the temporal execution check.
  // A negation's scope is a CLAUSE, not a token run: it ends at a clause boundary (. , ; :
  // em dash, newline), and at a sequencing or contrast word that starts a new clause
  // (then / rồi / và sau / sau đó / after that / but / nhưng ...). Coordination ("or publish",
  // "and publish") stays inside the negation, so a negated coordinated verb keeps its binding.
  // "do not change config and then after that publish" negates only "change config"; the
  // affirmative later clause stays visible to the effective order checks.
  const sanitized = probe
    .replace(/"[^"\n]*"|«[^»\n]*»/g, ' ')
    .replace(/\b(?:do not|don't|dont|must not|never|not|khong(?:\s+duoc)?|dung|chua)\b(?:(?!\b(?:but|nhung|tuy nhien|however|although|then|roi|va\s+sau|sau\s+do|after\s+that)\b)[^.,;:\n—])*/g, ' ');
  // Effective temporal execution tail rejects BEFORE the reference strip below removes it.
  if (GUIDANCE_TEMPORAL_EXECUTION.test(sanitized)) return false;
  const residue = sanitized
    .replace(/\b(?:if|neu)\s+[^.,;:\n]*?(?:\b(?:thi|then)\b|(?=[.,;:\n]|$))/g, ' ')
    // Temporal framing is stripped ONLY when the suffix beginning at sau/after does not
    // START with a recognized order phrase from the COMPLETE vocabulary ("sau nâng cấp
    // config" keeps the order whole; "sau đó/audit" strips) — a temporal reference must
    // never consume a recognized order of any class.
    .replace(/\b(?:sau|after)\s+[a-z]+/g, (temporal, offset, text) => (GUIDANCE_TEMPORAL_ORDER_HEAD.test(text.slice(offset)) ? temporal : ' '));
  // LEADING is start-anchored, so it is also applied to the head of each AFFIRMATIVE clause
  // (the text after a sequence word, colon, em dash, comma/semicolon/period, or contrast word):
  // "do not change config then release 3.5" opens a new order after "then".
  // A clause head whose order verb is the SUBJECT of a declarative predicate ("release policy
  // remains unchanged", "phát hành vẫn theo policy") is a preservation note, not an imperative:
  // the verb is followed by a declarative predicate word, so that head is not an order. Any
  // other head (object tail, version, imperative) stays an order.
  // Declarative subject + FINITE predicate only (remains/stays/van/giu nguyen/khong doi); a bare
  // participle ("unchanged") is an object complement and never exempts.
  const DECLARATIVE_SUBJECT_PREDICATE = new RegExp(`^\\s*(?:policy|version|config|chinh\\s+sach)\\s+(?:remains?|stays?|van|se\\s+giu\\s+nguyen|giu\\s+nguyen|khong\\s+doi)\\b|^\\s*(?:release|phat\\s+hanh)\\s+(?:notes?|policy|chinh\\s+sach)\\s+(?:remains?|stays?|van|giu\\s+nguyen|khong\\s+doi)\\b|^\\s*(?:phat\\s+hanh|release)\\s+van\\s+theo\\s+(?:policy|chinh\\s+sach)\\b`);
  // An "and/và" clause headed by an order verb is an affirmative execution tail.
  const AFFIRMATIVE_COORDINATED_TAIL = new RegExp(`\\b(?:and|va)\\s+(?:please\\s+)?(?:${GUIDANCE_LEADING_ORDER_VERBS}|${GUIDANCE_ANY_ORDER_VERBS})\\b(?!\\s+(?:notes?|policy|chinh\\s+sach)\\s+(?:remains?|stays?|van|giu\\s+nguyen|khong\\s+doi)\\b)`);
  const residueHeads = [residue, ...[...residue.matchAll(/[.,;:\n—]|\b(?:then|roi|va\s+sau|sau\s+do|after\s+that|but|nhung|tuy\s+nhien|however|although)\b/g)].map((m) => residue.slice(m.index + m[0].length))];
  // A preservation head stays exempt only when no affirmative order tail follows it.
  if (residueHeads.some((head) => GUIDANCE_LEADING_ORDER.test(head) && !(DECLARATIVE_SUBJECT_PREDICATE.test(head) && !AFFIRMATIVE_COORDINATED_TAIL.test(head)))) return false;
  if (AFFIRMATIVE_COORDINATED_TAIL.test(residue) && residueHeads.some((head) => DECLARATIVE_SUBJECT_PREDICATE.test(head))) return false;
  if (GUIDANCE_ANY_ORDER.test(residue)) return false;
  if (GUIDANCE_MUTATION_VERB.test(residue)) return false;
  if (GUIDANCE_LOOKUP_ORDER.test(residue)) return false;
  return true;
}

// A linkage phrase re-anchored to a NAMED scope ("keep this work on the X") names X as the
// NOTE's topic, not necessarily the open task's. X is FOREIGN unless EVERY content word of X
// matches the task's own explicit prompt. Scope reading is deterministic, not semantic: the
// phrase may contain slashes, ampersands, dotted FILE names (punctuation followed by an
// alphanumeric stays inside the scope, so "package.json" is one name, never truncated to
// "package") and quoted or parenthesized parts (parentheticals are asides and are stripped);
// it ends at punctuation, a NEWLINE or end of text. Words of 2-3 chars (API, CLI, MCP) count
// by EXACT equality; longer words match only as prefix + bound morphology suffix
// ("deployment" ~ "deploy"), so a prefix share alone never binds ("contractor" is not
// "contract", "production backlog" is not "deploy to production"). Quantifier and temporal
// fragments (only/just/also/for now/...) are never scope words. All this preserves the P0
// isolation: receipt/backlog reading never inherits a deploy order. No stored prompt never
// blocks.
export function guidanceReanchorsForeignScope(promptText, storedPrompt) {
  const match = String(promptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()
    .match(/\b(?:this|current)\s+(?:work|task|change|one)\s+(?:on|for|about|regarding|within|inside)\s+(?:the\s+|this\s+|our\s+)?([a-z0-9][a-z0-9 .\/_()&'-]*?)(?=[!?:;,]|\.(?![a-z0-9])|\r|\n|$)/);
  if (!match) return false;
  const prior = String(storedPrompt ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  if (!prior) return false;
  const scopeWords = match[1].replace(/[()]/g, ' ').replace(/\.(?![a-z0-9])/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length >= 2
    && !['work', 'task', 'this', 'that', 'scope', 'current', 'focus', 'focused', 'change', 'note', 'plan', 'only', 'just', 'also', 'too', 'still', 'again', 'first', 'next', 'then', 'now', 'later', 'the', 'and', 'for', 'our', 'its', 'with', 'into', 'from', 'of', 'to', 'in', 'on', 'at', 'by', 'or'].includes(w));
  if (scopeWords.length === 0) return false;
  const priorWords = prior.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  const wordMatches = (w) => priorWords.some((p) => {
    if (p === w) return true;
    if (w.length < 4 || p.length < 4) return false;
    const [short, long] = w.length <= p.length ? [w, p] : [p, w];
    return long.startsWith(short) && ['s', 'es', 'ed', 'ing', 'ment', 'ments', 'ion', 'ions', 'ly', 'er', 'ers', 'ation', 'ations'].includes(long.slice(short.length));
  });
  return !scopeWords.every(wordMatches);
}

export function reuseOrMintTaskInstanceId({ previousState = {}, promptText = '', commandText = '', targetFile = null, explicitId = null, continuingTask = false } = {}) {
  const explicit = typeof explicitId === 'string' ? explicitId.trim() : '';
  if (explicit && TASK_INSTANCE_ID_SHAPE.test(explicit)) return { id: explicit, origin: null };
  const prevId = previousState?.taskInstanceId;
  if (prevId) {
    // A 'system' origin (verified gate continuation stamped by the hook) keeps same-prompt refresh
    // rights like a hook-owned id; the CLI honors the origin the hook established, never mints it.
    const hookTurn = HOOK_STATE_SOURCES.includes(previousState.source)
      || (previousState.source === 'task-route' && (previousState.taskIdOrigin === 'hook' || previousState.taskIdOrigin === 'system'));
    const stored = previousState.routingContext?.lastExplicitUserPromptText;
    const samePrompt = Boolean(stored) && stored === promptText;
    const promptlessRefresh = Boolean(stored) && !promptText && Boolean(commandText || targetFile);
    // Guidance-only supplement (hook mirror): order-free owner note on open active work appends to
    // the same task; work orders, lookups, gate text and sealed contracts mint fresh.
    const guidanceOnly = !targetFile && !commandText
      && Boolean(stored) && Boolean(previousState?.routeSummary?.executionContract?.taskKind)
      && isGuidanceOnlySupplementText(promptText)
      && !guidanceReanchorsForeignScope(promptText, stored)
      && Array.isArray(previousState?.routeSummary?.executionContract?.completionEvidence)
      && previousState.routeSummary.executionContract.completionEvidence.length > 0
      && previousState?.routeSummary?.continuationState?.required !== false;
    if (hookTurn && (samePrompt || promptlessRefresh || guidanceOnly)) {
      return guidanceOnly && !samePrompt
        ? { id: prevId, origin: 'hook', guidance: true }
        : { id: prevId, origin: 'hook' };
    }
    // Native CLI-only owner note: never stamps origin 'hook'; reuses the id only with open obligations.
    const cliGuidance = previousState.source === 'task-route' && Boolean(stored) && guidanceOnly;
    if (cliGuidance) return { id: prevId, origin: null, guidance: true };
    if (continuingTask) return { id: prevId, origin: null };
  }
  return { id: `task-${crypto.randomBytes(16).toString('hex')}`, origin: null };
}

// V5-03: no host writes route markers into its transcript, so the real "same fix failed again" count comes from the
// session's own verification receipts: the same check failing again on CHANGED content. The first failure is the
// repro, a rerun without an edit is not a fix attempt, and a pass closes the loop.
export function withLedgerFixLoop(signals, ledger) {
  const last = new Map();
  for (const r of Array.isArray(ledger?.receipts) ? ledger.receipts : []) {
    if (r?.kind !== 'verification' || !r.command || r.exitStatusUnproven || r.taskInstanceId !== ledger.taskInstanceId) continue;
    if (r.success) { last.delete(r.command); continue; }
    const content = r.verdict?.contentFp ?? null;
    const seen = last.get(r.command);
    if (!seen) last.set(r.command, { content, failedFixes: 0 });
    else if (content && content !== seen.content) last.set(r.command, { content, failedFixes: seen.failedFixes + 1 });
  }
  const count = Math.max(0, ...[...last.values()].map((v) => v.failedFixes));
  return count > (signals?.fixLoopCount ?? 0) ? { ...signals, fixLoopCount: count } : signals;
}

async function main() {
  const args = process.argv.slice(2);
  const rootDir = getRootDir(args);
  const sharedStatePath = path.join(rootDir, '.claude', 'ukit', 'skill-router-state.json');
  const routeCachePath = path.join(rootDir, '.claude', 'ukit', 'route-cache.json');
  const routeAuditPath = path.join(rootDir, '.ukit', 'storage', 'cache', 'route-audit.json');
  const requestedSession = normalizeSessionId(readFlagValue(args, '--session-id'));
  const sessionRoutePath = requestedSession && path.join(rootDir, '.ukit', 'storage', 'cache', 'route-state', `${requestedSession.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`);
  let expectedRouteBytes = null;
  if (sessionRoutePath) {
    try {
      expectedRouteBytes = await fs.readFile(sessionRoutePath, 'utf8');
      const route = JSON.parse(expectedRouteBytes);
      if (!route || route.sessionId !== requestedSession || !route.taskInstanceId) throw new Error('invalid session route');
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('existing session route unavailable');
    }
  }
  const persistedPreviousState = normalizeRetiredSkillState(await readJson(sharedStatePath, {}));
  // BL-017 (SPEC FR-005): detached hook-path shadow pass — skill-router.sh
  // spawns this fire-and-forget per emitted route. Self-deadline so a wedged
  // import/read can never leave an orphan (same watchdog posture as the hook).
  if (args.includes('--decision-shadow')) {
    setTimeout(() => process.exit(0), DECISION_SHADOW_DETACHED_CAP_MS * 2).unref();
    await runHookPathDecisionShadow({
      rootDir,
      statePath: sharedStatePath,
      targetFile: readFlagValue(args, '--target-file') ?? null,
    });
    return;
  }

  const sessionId = normalizeSessionId(readFlagValue(args, '--session-id'));
  const previousStateOwnershipBlocked = hasRouteStateOwner(persistedPreviousState)
    && !isRouteStateCompatible(persistedPreviousState, sessionId);
  const sessionSidecar = previousStateOwnershipBlocked && sessionId
    ? normalizeRetiredSkillState(await readJson(path.join(rootDir, '.ukit', 'storage', 'cache', 'route-state', `${sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`), {}))
    : {};
  const candidatePreviousState = previousStateOwnershipBlocked
    ? (isRouteStateCompatible(sessionSidecar, sessionId) && sessionSidecar.sessionId === sessionId ? sessionSidecar : {})
    : persistedPreviousState;
  // Only a committed publication seeds the previous route: a pending marker, or a shared document whose
  // revision the sidecar never confirmed, is an interrupted write. Legacy state without a revision is kept.
  const previousState = !sessionId || !isRouteStateCompatible(candidatePreviousState, sessionId)
    ? candidatePreviousState
    : candidatePreviousState.routePublicationIncomplete ? {}
    : await (async () => {
      const committed = await readJson(path.join(rootDir, '.ukit', 'storage', 'cache', 'route-state', `${sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`), {});
      if (committed.routePublicationIncomplete) return {};
      if (!candidatePreviousState.routePersistenceRevision) return candidatePreviousState;
      return committed.routePersistenceRevision === candidatePreviousState.routePersistenceRevision ? candidatePreviousState : {};
    })();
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
  let promptText = args
    .filter((arg, index) => !isFlagOrValue(args, index))
    .join(' ')
    .trim();

  if (!promptText && !commandText && !targetFile) {
    console.error('Usage: node .codex/ukit/index/route-task.mjs "<prompt>" [--tool-command <cmd>] [--target <file>] [--type trivial|simple|non-trivial] [--session-id <id>] [--adapter codex|claude|antigravity]');
    process.exitCode = 1;
    return;
  }

  const continuingTask = Boolean(previousState.taskInstanceId && lastPrompt
    && /^(?:continue|resume|keep going|go on|proceed|tiep tuc|lam tiep)(?:\s+(?:with\s+)?(?:the\s+|this\s+)?(?:previous\s+|last\s+|current\s+|same\s+)?(?:implementation\s+)?(?:task|work))?(?:\s+(?:thoi|di|đi|nhe|nao|nua|a|ha|please|pls|now|then))*\s*[.!]?$/i.test(
      promptText.normalize('NFD').replace(/[̀-ͯ]/g, '').trim()));
  const { id: taskInstanceId, origin: taskIdOrigin, guidance: guidanceReuse } = reuseOrMintTaskInstanceId({
    previousState,
    promptText,
    commandText,
    targetFile,
    explicitId: readFlagValue(args, '--task-instance-id'),
    continuingTask,
  });
  // Guidance is neither a new request nor a progress event; restore live obligations at each emission.
  const guidanceRefresh = Boolean(guidanceReuse) && Boolean(lastPrompt);
  if (continuingTask || guidanceRefresh) promptText = lastPrompt;
  const carryGuidanceState = (state) => {
    if (sessionId && previousState.ownerControl?.kind === 'stop' && previousState.ownerControl.sessionId === sessionId) {
      state.ownerControl = previousState.ownerControl;
    }
    if (!guidanceRefresh || state.taskInstanceId !== previousState.taskInstanceId) return state;
    state.requestKey = previousState.requestKey;
    state.routingContext = { ...previousState.routingContext };
    state.routeSummary ||= {};
    for (const key of ['executionContract', 'expectedSourceFiles', 'expectedSourceProvenance', 'completionState', 'continuationState', 'executionMode']) {
      if (previousState.routeSummary[key] !== undefined) state.routeSummary[key] = previousState.routeSummary[key];
      else delete state.routeSummary[key];
    }
    state.fingerprint = buildRouteStateFingerprint(state);
    return state;
  };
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
    playbookTiers: await playbookTierFingerprint(rootDir),
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? null,
    activeSkills: preparedRoute.activeSkills,
    routingContext: preparedRoute.routingContext,
    previousContextSnapshot,
    recentOutputSnapshot,
    autonomyLevel: resolveAutonomyLevel(escalationConfig),
  });
  // BL-013: bounded session-history signals from the transcript pointer
  // (--transcript flag or UKIT_TRANSCRIPT_PATH env; absent → degraded zeroed
  // struct). Extracted once here so provisional/cached/final emissions carry
  // the identical counters/enums — never raw transcript text.
  const transcriptPath = readFlagValue(args, '--transcript')
    ?? process.env.UKIT_TRANSCRIPT_PATH
    ?? null;
  const historySignals = withLedgerFixLoop(await extractHistorySignalsAsync({
    transcriptPath,
    routeFingerprint: previousState?.requestKey === requestKey
      ? previousState?.fingerprint ?? null
      : null,
    requestKey,
  }), sessionId ? await readExecutionLedger(rootDir, { session_id: sessionId }).catch(() => null) : null);
  // V5-03: a fix that failed again since the stored route was written is new evidence — a verbatim reuse would
  // hide the loop from the escalation below.
  const priorSummary = previousState?.routeSummary;
  const loopGrew = isFixLoopEscalationDue({ historySignals, config: escalationConfig })
    && (!priorSummary?.escalatedLane || historySignals.fixLoopCount > (priorSummary.historySignals?.fixLoopCount ?? 0));
  const reusableState = loopGrew ? null : reuseSharedRouteState({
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
    // BL-013: refresh the bounded counters on a same-requestKey reuse — the
    // emitted state always carries current signals even when the route body
    // is reused verbatim.
    if (historySignals && reusableState.routeSummary) {
      reusableState.routeSummary = {
        ...reusableState.routeSummary,
        historySignals,
      };
    }
    const sharedState = carryGuidanceState({ ...reusableState, taskInstanceId, taskIdOrigin, source: 'task-route', ts: Date.now() });
    if (canPersistRouteState) {
      try { await requirePersistedRouteState(sharedStatePath, sharedState, { expectedRouteBytes }); }
      catch (error) { console.error(`route-task: state persist degraded — ${error?.message ?? error}`); }
    }
    printRouteState(await withPlaybookBody(sharedState));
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
      // BL-013: refresh the bounded counters on a cached-route reuse — identical
      // merge rule as the prior-state reuse above.
      if (historySignals) {
        rescuedRouteSummary.historySignals = historySignals;
      }
      applyRescueBiasToRouteSummary(rescuedRouteSummary);
      applyEscalationToRouteSummary(rescuedRouteSummary, {
        config: escalationConfig,
        targetFile: cachedRouteState.routingContext?.targetFile ?? null,
        rootDir: rootDir,
        sessionId,
      });
      // BL-018: re-run the fix-loop transition on the rescued summary — a
      // refreshed fixLoopCount may trip, escalate, or exhaust (BLOCKED); the
      // cached summary doubles as the previous emission for exhaustion.
      if (isFixLoopEscalationDue({ historySignals: rescuedRouteSummary.historySignals, config: escalationConfig })) {
        // Same fingerprint the persisted sharedState carries below — the
        // escalation record stamps it so the next emission's same-loop join
        // (exhaustion/blocked-terminal/preserve) binds only this route.
        const rescuedRouteFingerprint = buildRouteStateFingerprint({
          ...cachedRouteState,
          requestKey,
          routeSummary: rescuedRouteSummary,
        });
        await applyFixLoopEscalation({
          routeSummary: rescuedRouteSummary,
          routingContext: cachedRouteState.routingContext ?? {},
          previousRouteSummary: cachedRouteState.routeSummary,
          routeFingerprint: rescuedRouteFingerprint,
          config: escalationConfig,
          ask: ({ batch }) => askUnicDecisionBatch({
            rootDir,
            config: escalationConfig,
            batch,
          }),
          appendReceipt: (receipt) => appendDecisionReceipt(rootDir, receipt),
          runtimeForensicsPresent: await runtimeForensicsRegistered({ projectRoot: rootDir }),
        });
      }
      appendRiskEscalationSegment(rescuedRouteSummary);
    }
    const sharedState = {
      ...cachedRouteState,
      taskInstanceId,
      taskIdOrigin,
      ...(sessionId ? { sessionId } : {}),
      source: 'task-route',
      ts: Date.now(),
      requestKey,
      routeSummary: rescuedRouteSummary,
    };
    carryGuidanceState(sharedState);
    sharedState.fingerprint = buildRouteStateFingerprint(sharedState);
    if (canPersistCachedRouteState) {
      // Advisory persistence — an EACCES/ENOSPC under the lock must never lose
      // the printed route; degrade to stderr and print anyway.
      try {
        await requirePersistedRouteState(sharedStatePath, sharedState, { expectedRouteBytes });
        await appendRouteAuditEntry(routeAuditPath, buildRouteAuditEntry({
          state: sharedState,
        }));
      } catch (error) {
        console.error(`route-task: state persist degraded — ${error?.message ?? error}`);
      }
    }
    printRouteState(await withPlaybookBody(sharedState));
    return;
  }

  const helperCacheSnapshot = await readHelperCacheSnapshot({
    rootDir,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? '',
    routingContext: preparedRoute.routingContext,
    useIndexedContext,
    autonomyLevel: resolveAutonomyLevel(escalationConfig),
  });
  const route = await finalizeTaskRoute({
    rootDir,
    commandNamespace,
    preparedRoute,
    projectVerification,
    transcriptPath,
    cachedContextResult: helperCacheSnapshot.contextResult,
    cachedVerificationPlan: helperCacheSnapshot.verificationPlan,
    useIndexedContext,
    previousContextSnapshot,
    recentOutputSnapshot,
    previousRouteSummary: previousState?.routeSummary ?? null,
    escalationConfig,
    sessionId,
    indexGeneratedAtMs,
    historySignals,
  });
  await seedHelperCaches({
    rootDir,
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint ?? '',
    helperCacheSnapshot,
    route,
    autonomyLevel: resolveAutonomyLevel(escalationConfig),
  });

  const sharedState = createSharedRouteState({
    route,
    source: 'task-route',
    requestKey,
    indexGeneratedAtMs,
    sessionId,
    taskInstanceId,
  });
  if (taskIdOrigin) sharedState.taskIdOrigin = taskIdOrigin;
  carryGuidanceState(sharedState);
  if (canPersistRouteState) {
    // Advisory persistence — an EACCES/ENOSPC under the lock must never lose
    // the printed route; degrade to stderr and print anyway.
    try {
      await requirePersistedRouteState(sharedStatePath, sharedState, { expectedRouteBytes });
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

  printRouteState(await withPlaybookBody(sharedState));

  // 3.3.0: Codex has no hook lifecycle — route-task is the one helper it runs
  // per task, so it doubles as the self-improve trigger there. Fire-and-forget:
  // detached child, rate-limited inside the trigger, never throws. Opt out
  // with UKIT_SELF_IMPROVE=0 (tests/CI) or learning.selfImprove.enabled:false.
  if (process.env.UKIT_SELF_IMPROVE !== '0') {
    try {
      const { triggerSelfImprove, triggerEpisodeStart } = await import('../runtime/self-improve-trigger.mjs');
      triggerSelfImprove({ projectRoot: rootDir });
      // Codex has no SessionStart/SessionEnd: the routed prompt is its only lifecycle point.
      // Same 10 min marker as the other engines, so later prompts pay one async read.
      await triggerEpisodeStart({ projectRoot: rootDir });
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
  skipVision = false,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const normalizedPrompt = String(promptText || '').trim();
  const normalizedCommand = String(commandText || '').trim();
  const normalizedTarget = normalizeRelativeFile(absoluteRoot, targetFile);
  // Greeting fast-path: a pure social turn short-circuits BEFORE any skill
  // scan, index work or vision resolution. executionScores/candidates keep
  // the zero-signal shape downstream consumers expect; the mode is stamped
  // informational and routingContext.greetingFastPath tells finalizeTaskRoute
  // to skip the playbook scan and the decision-plane shadow.
  if (isPureGreetingPrompt({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
  })) {
    const greetingScores = deriveExecutionScores({
      promptText: '',
      commandText: '',
      targetFile: null,
      intentMode: null,
      taskType: '',
    });
    return {
      rootDir: absoluteRoot,
      activeSkills: [],
      routingContext: {
        adapter: String(adapter || 'claude').trim() || 'claude',
        promptText: normalizedPrompt,
        lastExplicitUserPromptText: normalizedPrompt || String(lastExplicitUserPromptText || '').trim(),
        commandText: normalizedCommand,
        targetFile: null,
        contextIntent: '',
        taskType: '',
        intentMode: null,
        executionScores: greetingScores,
        executionCandidates: buildExecutionModeCandidates({
          promptText: '',
          commandText: '',
          targetFile: null,
          intentMode: null,
          executionScores: greetingScores,
        }),
        executionMode: 'informational',
        greetingFastPath: true,
        orchestrationSignals: deriveRouteOrchestrationSignals({
          promptText: normalizedPrompt,
          commandText: normalizedCommand,
        }),
        visionLane: false,
        visionReason: null,
        visionModel: null,
        visionAdvisory: null,
      },
    };
  }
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
  const visionInfo = skipVision ? null : await resolveVisionLane({
    rootDir: absoluteRoot,
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    visionFlag: Boolean(visionFlag),
  });
  const orchestrationSignals = deriveRouteOrchestrationSignals({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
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
      orchestrationSignals,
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
// The detached hook-path child blocks nothing (fire-and-forget, own watchdog),
// so it may honour the configured decisionPlane.timeoutMs up to this ceiling.
// Measured 8-question batches take ~2s typical with 3-6s tails, so the inline
// 3s cap timed out a large share of calls and tripped the circuit breaker.
const DECISION_SHADOW_DETACHED_CAP_MS = 8000;

// Route shadow = observation-only (no consumer changes behaviour), so it is
// strictly opt-in: `decisionPlane.routeShadow.enabled === true`. Enabled runs
// are bounded by a per-day call budget (`maxPerDay`, default 20), a hard
// timeout (`timeoutMs`, default 8000 ceiling, killed with SIGKILL) and a cooldown after
// a deterministic provider rejection (`rejectCooldownMs`, default 10 min) so a
// misconfigured endpoint is never retried per prompt.
const ROUTE_SHADOW_DEFAULTS = Object.freeze({ maxPerDay: 20, timeoutMs: 8000, rejectCooldownMs: 600_000 });
const ROUTE_SHADOW_REJECT_CODES = new Set(['endpoint-rejected', 'auth-rejected', 'gateway-error']);

export function resolveRouteShadowPolicy(config = null) {
  const raw = config?.decisionPlane?.routeShadow;
  const pos = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
  return {
    enabled: raw?.enabled === true,
    // Explicit second opt-in: run on the calling thread (blocks up to timeoutMs).
    inline: raw?.inline === true,
    maxPerDay: Number.isFinite(raw?.maxPerDay) && raw.maxPerDay >= 0 ? Math.floor(raw.maxPerDay) : ROUTE_SHADOW_DEFAULTS.maxPerDay,
    timeoutMs: pos(raw?.timeoutMs, ROUTE_SHADOW_DEFAULTS.timeoutMs),
    rejectCooldownMs: pos(raw?.rejectCooldownMs, ROUTE_SHADOW_DEFAULTS.rejectCooldownMs),
  };
}

function routeShadowGuardPath(rootDir) {
  return path.join(rootDir, '.ukit', 'storage', 'cache', 'route-shadow-guard.json');
}

function readRouteShadowGuard(rootDir) {
  try {
    const raw = JSON.parse(fsSync.readFileSync(routeShadowGuardPath(rootDir), 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function writeRouteShadowGuard(rootDir, next) {
  try {
    const file = routeShadowGuardPath(rootDir);
    fsSync.mkdirSync(path.dirname(file), { recursive: true });
    // tmp + rename: a concurrent reader never sees a torn file (which would reset count and cooldown).
    const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
    fsSync.writeFileSync(tmp, JSON.stringify(next), 'utf8');
    try { fsSync.renameSync(tmp, file); } catch (e) { try { fsSync.rmSync(tmp, { force: true }); } catch { /* ignore */ } throw e; }
  } catch {
    // Advisory state: a write failure only loosens the guard for one prompt.
  }
}

// Claims one budget unit (returns a skip code instead when the shadow must not
// run). The claim is taken BEFORE the call so a crash cannot leak free calls.
// The read-check-increment runs under an exclusive lock file so two concurrent prompts cannot both
// take the last unit; a busy lock (or one that cannot be created) skips the shadow (fail closed).
// A lock left by a crashed claimer is ignored after ROUTE_SHADOW_LOCK_STALE_MS.
const ROUTE_SHADOW_LOCK_STALE_MS = 10_000;
// Runs fn under the guard-file lock, or returns null when the lock cannot be taken (callers fail
// closed). The lock holds a per-call token; it is removed only by its owner. A stale takeover
// re-checks what it moved: a fresh lock moved by mistake (another taker won meanwhile) is put back.
function withRouteShadowLock(rootDir, fn) {
  const lock = `${routeShadowGuardPath(rootDir)}.lock`;
  const token = `${process.pid}-${Math.random().toString(16).slice(2)}`;
  const take = () => { fsSync.mkdirSync(path.dirname(lock), { recursive: true }); fsSync.writeFileSync(lock, token, { flag: 'wx' }); };
  const isStale = (p) => Date.now() - fsSync.statSync(p).mtimeMs >= ROUTE_SHADOW_LOCK_STALE_MS;
  try { take(); } catch (e) {
    if (e?.code !== 'EEXIST') return null;
    try {
      if (!isStale(lock)) return null;
      const grave = `${lock}.stale-${token}`;
      fsSync.renameSync(lock, grave);
      if (!isStale(grave)) { try { fsSync.linkSync(grave, lock); } catch { /* a newer lock exists */ } fsSync.rmSync(grave, { force: true }); return null; }
      fsSync.rmSync(grave, { force: true });
      take();
    } catch { return null; }
  }
  try { return fn(); } finally {
    try { if (fsSync.readFileSync(lock, 'utf8') === token) fsSync.rmSync(lock, { force: true }); } catch { /* gone */ }
  }
}

function claimRouteShadowSlot(rootDir, policy, nowMs) {
  return withRouteShadowLock(rootDir, () => claimRouteShadowSlotLocked(rootDir, policy, nowMs)) ?? { skip: 'budget-lock' };
}

function claimRouteShadowSlotLocked(rootDir, policy, nowMs) {
  const guard = readRouteShadowGuard(rootDir);
  if (Number.isFinite(guard.cooldownUntil) && nowMs < guard.cooldownUntil) return { skip: 'cooldown' };
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const count = guard.day === day && Number.isInteger(guard.count) ? guard.count : 0;
  if (count >= policy.maxPerDay) return { skip: 'budget-exhausted' };
  writeRouteShadowGuard(rootDir, { ...guard, day, count: count + 1 });
  return { day };
}

function recordRouteShadowOutcome(rootDir, policy, fallbackCode, nowMs) {
  if (!ROUTE_SHADOW_REJECT_CODES.has(fallbackCode)) return;
  // Same lock as the claim, so a concurrent claim's count increment is never overwritten.
  withRouteShadowLock(rootDir, () => writeRouteShadowGuard(rootDir, {
    ...readRouteShadowGuard(rootDir),
    cooldownUntil: nowMs + policy.rejectCooldownMs,
    cooldownReason: fallbackCode,
  }));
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
// BL-017: the adopted families map to the fields the route already resolved —
// playbook-select → playbookId ('none' when unrouted), laneDeepening →
// executionMode. The review/cross-check/verification-depth baselines are
// produced by later wave modules; until then their baseline stays null and
// receipts record bands + agreement 'unknown' — real data, not fabricated.
// Route-shadow questions that add no observation: asked authoritatively by the
// fix-loop escalation batch (verification.depth.v1) and without a route-level
// baseline to compare against here.
const SHADOW_REDUNDANT_KEYS = new Set(['verification.depth.v1']);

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
  if (decisionKey === 'playbook.select.v1') {
    return routeSummary?.playbookId ?? 'none';
  }
  if (decisionKey === 'lane.deepening.v1') {
    return routeSummary?.executionMode ?? null;
  }
  // BL-019: the deterministic pick is the effective tier — measuredTier when
  // the promoted map already owns the route, else the static modelTier.
  if (decisionKey === 'tier.selection.v1') {
    return routeSummary?.measuredTier ?? routeSummary?.executionContract?.modelTier ?? null;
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
// fallbackCode, agreement, batchId}. Never carries state text, prompts, or
// secrets.
function buildDecisionShadowReceipt({ stage, result, routeSummary, questions = [], batchId = null }) {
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
    batchId,
  };
}

// BL-017 (SPEC FR-005): per-question receipt rows — one decisions.tsv append
// per enabled question in the batch, all sharing `batchId` (carried inside the
// checkpoint cell: the receipt signature is consumed unchanged). An answered
// question scores its own agreement against the deterministic baseline; an
// adapter miss keeps fallbackCode 'no-answer' rather than dropping the row —
// a silent gap is how coverage numbers go stale. Typed failures ride kind
// 'fallback' so the deterministic policy visibly stayed in force.
async function appendPerQuestionShadowReceipts({
  rootDir,
  stage,
  result,
  routeSummary,
  questions,
  batchId,
  routeFingerprint = null,
  appendDecisionImpl,
  now,
}) {
  const append = appendDecisionImpl ?? appendDecisionReceipt;
  const answers = Array.isArray(result?.answers) ? result.answers : [];
  const answerByKey = new Map(
    answers
      .filter((a) => a?.decisionKey && a?.validationStatus === 'valid')
      .map((a) => [a.decisionKey, a]),
  );
  const outcomeClass = result?.status ?? 'unavailable';
  const kind = outcomeClass === 'unavailable' ? 'fallback' : 'shadow';
  // Route identity (joins receipts to route-audit rows): first 16 chars of the
  // fingerprint digest; `batch=` stays first so older parsers keep working.
  const fpDigest = typeof routeFingerprint === 'string' && routeFingerprint
    ? routeFingerprint.replace(/^routefp-v3:/, '').slice(0, 16)
    : '';
  const checkpointCell = `${result?.checkpoint ?? 'no-checkpoint'} batch=${batchId}${fpDigest ? ` route=${fpDigest}` : ''}`;
  for (const question of questions) {
    const answer = answerByKey.get(question.decisionKey) ?? null;
    let agreement = 'unknown';
    if (answer) {
      const label = answerCandidateLabel(answer, question);
      const baseline = shadowBaselineFor(question.decisionKey, routeSummary);
      if (label !== null && baseline !== null && baseline !== undefined) {
        agreement = label.toLowerCase() === String(baseline).toLowerCase()
          ? 'agree'
          : 'disagree';
      }
    }
    // Gateway rejections keep their HTTP status (e.g. endpoint-rejected:400)
    // so a contract break is distinguishable from a missing route.
    const fallbackCode = result?.fallbackCode
      ? (Number.isInteger(result?.httpStatus) ? `${result.fallbackCode}:${result.httpStatus}` : result.fallbackCode)
      : (answer ? null : 'no-answer');
    try {
      await append(rootDir, {
        kind,
        boundary: 'route',
        stage,
        outcomeClass,
        checkpoint: checkpointCell,
        latencyClass: result?.latencyClass ?? 'unknown',
        decisionKeys: [question.decisionKey],
        agreement,
        fallbackCode,
        now: now(),
      });
    } catch {
      // Receipt loss is advisory — never fail the route over telemetry.
    }
  }
}

/**
 * Run the decision-plane shadow adapter for a finalized route. Returns the
 * redacted receipt, or null when the plane is off / no family is enabled.
 * Deadline-bounded (spawn timeout capped at DECISION_SHADOW_TIMEOUT_CAP_MS);
 * every failure degrades to a receipt with outcomeClass 'unavailable' —
 * never throws, never blocks the route.
 */
// A spawnSync that hit its `timeout` ran past its deadline ('deadline-exceeded'); any other failure never started.
function spawnFailureCode(spawned) {
  return spawned?.error?.code === 'ETIMEDOUT' ? 'deadline-exceeded' : 'adapter-spawn-failed';
}

export async function runRouteDecisionShadow({
  rootDir = process.cwd(),
  config = null,
  routeSummary = null,
  routingContext = {},
  spawnImpl = spawnSync,
  appendDecisionImpl = null,
  now = () => Date.now(),
  timeoutCapMs = DECISION_SHADOW_TIMEOUT_CAP_MS,
  inline = false,
  routeFingerprint = null,
} = {}) {
  const stage = resolveDecisionPlaneStage(config);
  if (stage === 'off') return null;
  // Strictly opt-in (the answer has no consumer). An inline caller (helper /
  // Codex path) would block the prompt on spawnSync, so it never runs there —
  // only the detached `--decision-shadow` child does.
  const policy = resolveRouteShadowPolicy(config);
  if (!policy.enabled || (inline && !policy.inline)) return null;
  // Greeting fast-path: a social turn carries nothing the decision plane could
  // answer — never spawn the adapter shadow for one.
  if (routingContext?.greetingFastPath) return null;
  // Observation-only batch: honour the adapter request caps without a second
  // call. Selection is semantic, not positional: (1) enums over maxEnumLabels
  // are never truncated, they are skipped (`enum-cap`); (2) questions the route
  // cannot compare to a deterministic baseline AND that another stage already
  // asks authoritatively are redundant here; (3) the remainder is ranked
  // baseline-comparable first, table order within a rank, and cut at
  // maxBatchQuestions (`batch-cap`). Every skip is reported with its reason.
  const shadowCaps = {
    batch: Number.isInteger(config?.decisionPlane?.maxBatchQuestions) && config.decisionPlane.maxBatchQuestions > 0
      ? config.decisionPlane.maxBatchQuestions : 8,
    labels: Number.isInteger(config?.decisionPlane?.maxEnumLabels) && config.decisionPlane.maxEnumLabels > 0
      ? config.decisionPlane.maxEnumLabels : 11,
  };
  const wanted = buildShadowDecisionQuestions(config);
  const skippedDecisions = [];
  const candidatesForBatch = [];
  for (const q of wanted) {
    if ((q.candidates?.length ?? 0) > shadowCaps.labels) {
      skippedDecisions.push({ decisionKey: q.decisionKey, reason: 'enum-cap' });
    } else if (SHADOW_REDUNDANT_KEYS.has(q.decisionKey)) {
      skippedDecisions.push({ decisionKey: q.decisionKey, reason: 'redundant' });
    } else {
      candidatesForBatch.push(q);
    }
  }
  // A shadow answer with no deterministic baseline can never be scored
  // (agreement 'unknown'), so asking it only spends tokens: skip it
  // (`no-baseline`). Comparable questions keep table order, cut at the cap.
  const hasBaseline = (q) => shadowBaselineFor(q.decisionKey, routeSummary) != null;
  // A baseline outside the question's candidate vocabulary can never be
  // agreed with (e.g. rescue-override 'execute-current-milestone'): skip it
  // (`baseline-out-of-vocab`) rather than score a guaranteed disagree.
  const inVocab = (q) => {
    const value = String(shadowBaselineFor(q.decisionKey, routeSummary)).toLowerCase();
    return (q.candidates ?? []).some((c) => String(c).toLowerCase() === value);
  };
  const ranked = candidatesForBatch.filter((q) => hasBaseline(q) && inVocab(q));
  const picked = new Set(ranked.slice(0, shadowCaps.batch));
  for (const q of candidatesForBatch) {
    if (!picked.has(q)) {
      const reason = !hasBaseline(q) ? 'no-baseline' : !inVocab(q) ? 'baseline-out-of-vocab' : 'batch-cap';
      skippedDecisions.push({ decisionKey: q.decisionKey, reason });
    }
  }
  const questions = candidatesForBatch.filter((q) => picked.has(q));
  const skippedDecisionKeys = skippedDecisions.map((d) => d.decisionKey);
  if (questions.length === 0) {
    return { stage, outcomeClass: 'skipped', decisionKeys: [], probabilityBands: {},
      checkpoint: null, latencyClass: 'unknown', fallbackCode: 'no-enabled-families',
      agreement: 'unknown' };
  }

  const cliPath = process.env.UKIT_DECISION_CLI_PATH || UNIC_DECISION_CLI_PATH;
  const timeoutMs = Math.min(
    (Number.isFinite(config?.decisionPlane?.timeoutMs)
      ? config.decisionPlane.timeoutMs
      : timeoutCapMs) + 1000,
    timeoutCapMs + 1000,
    policy.timeoutMs + 1000,
  );
  const batchId = `route-shadow-${now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  // BL-017: historySignals feed laneDeepening/verificationDepth features —
  // bounded counters only (BL-013 contract: never transcript text).
  const hist = routeSummary?.historySignals ?? null;
  const batch = {
    batchId,
    boundary: 'route',
    deadlineMs: Math.max(500, timeoutMs - 1000),
    statePacket: {
      stateVersion: 1,
      taskClass: routingContext.taskClass ?? routingContext.taskType ?? 'unknown',
      intentSignals: routingContext.intentMode ? [routingContext.intentMode] : [],
      targetClass: routingContext.targetFile ? 'file-target' : 'no-target',
      execution: routeSummary?.executionMode ? { mode: routeSummary.executionMode } : {},
      riskSignals: routeSummary?.riskFloor?.codes ?? [],
      history: hist
        ? {
            priorAttemptCount: Math.max(0, Math.trunc(hist.priorAttemptCount ?? 0) || 0),
            fixLoopCount: Math.max(0, Math.trunc(hist.fixLoopCount ?? 0) || 0),
            sameSymptomReask: hist.sameSymptomReask === true,
            correctionEvents: Math.max(0, Math.trunc(hist.correctionEvents ?? hist.correctionCount ?? 0) || 0),
            degraded: hist.degraded === true,
          }
        : null,
    },
    questions,
  };

  let result = null;
  const startedAt = now();
  // FR-004: skip the CLI spawn while the persisted decision circuit is open
  // (half-open does not skip — the CLI claims the probe). Any failure = closed.
  let circuitOpen = false;
  try {
    const { isDecisionCircuitOpen } = await import('./unic-decision.mjs');
    circuitOpen = isDecisionCircuitOpen(rootDir, { config, now }) === true;
  } catch {
    circuitOpen = false;
  }
  const slot = circuitOpen ? null : claimRouteShadowSlot(rootDir, policy, startedAt);
  if (slot?.skip) {
    // Cooldown / budget: no spawn, no receipt rows — a skipped call is free.
    return { stage, outcomeClass: 'skipped', decisionKeys: [], probabilityBands: {},
      checkpoint: null, latencyClass: 'unknown', fallbackCode: slot.skip, agreement: 'unknown' };
  }
  if (circuitOpen) {
    result = { status: 'unavailable', fallbackCode: 'circuit-open' };
  } else try {
    const spawned = spawnImpl(
      process.execPath,
      [cliPath, '--root', rootDir],
      {
        cwd: rootDir,
        input: JSON.stringify(batch),
        encoding: 'utf8',
        timeout: timeoutMs,
        killSignal: 'SIGKILL',
      },
    );
    if (spawned && !spawned.error && spawned.status === 0 && spawned.stdout) {
      result = JSON.parse(spawned.stdout);
    } else {
      result = { status: 'unavailable', fallbackCode: spawnFailureCode(spawned) };
    }
  } catch {
    result = { status: 'unavailable', fallbackCode: 'adapter-spawn-failed' };
  }
  if (!result || typeof result !== 'object') {
    result = { status: 'unavailable', fallbackCode: 'malformed-response' };
  }
  recordRouteShadowOutcome(rootDir, policy, result.fallbackCode, now());
  if (result.latencyClass == null) {
    const elapsed = now() - startedAt;
    result = {
      ...result,
      latencyClass: elapsed < 250 ? 'fast' : elapsed < 2000 ? 'normal' : 'slow',
    };
  }

  // Partial coverage is never reported as full success.
  if (skippedDecisions.length > 0 && result.status === 'accepted') {
    result = { ...result, status: 'partial' };
  }
  const receipt = buildDecisionShadowReceipt({
    stage,
    result,
    routeSummary,
    questions,
    batchId,
  });
  // BL-017: batched emission — one append-only decisions.tsv row per enabled
  // question sharing batchId; codes/bands only via the ledger's typed receipt
  // writer (statically imported above alongside recordLedgerEvent). Receipt

  // append failures stay advisory inside the helper.
  await appendPerQuestionShadowReceipts({
    rootDir,
    stage,
    result,
    routeSummary,
    questions,
    batchId,
    routeFingerprint,
    appendDecisionImpl,
    now,
  });
  // BL-019 (SPEC FR-001): the measured-vs-static A/B row — logged once per
  // route whenever a derived tier-map.json exists and the tier-selection
  // family isn't stage-off (inherited shadow stage). The raw map pick is
  // logged even on 'hold' (the A/B collection is the point); the static tier
  // is rebuilt from the contract literal so a promoted modelTier can't fake
  // its own baseline. Bounded cells only — tier names + counts + promotion.
  if (resolveDecisionFamilyStage(config, 'tier-selection') !== 'off') {
    try {
      const tierMap = await loadTierMap(rootDir);
      if (tierMap) {
        const staticTier = buildExecutionContract(routeSummary?.executionMode)?.modelTier
          ?? routeSummary?.executionContract?.modelTier
          ?? null;
        const measuredPick = tierMap.byMode?.[routeSummary?.executionMode] ?? null;
        const append = appendDecisionImpl ?? appendDecisionReceipt;
        await append(rootDir, {
          kind: 'shadow',
          boundary: 'tier-selection',
          stage,
          outcomeClass: 'tier-ab',
          checkpoint: `batch=${batchId} promotion=${tierMap.decision} joined=${tierMap.joinedRoutes} agreement=${(tierMap.agreement ?? 0).toFixed(2)} static=${staticTier ?? 'unknown'} measured=${measuredPick ?? 'none'}`,
          latencyClass: 'fast',
          decisionKeys: ['tier.selection.v1'],
          agreement: staticTier && measuredPick
            ? (measuredPick === staticTier ? 'agree' : 'disagree')
            : 'unknown',
          fallbackCode: measuredPick ? null : 'no-measured-pick',
          now: now(),
        });
      }
    } catch {
      // Receipt loss is advisory — never fail the route over telemetry.
    }
  }
  return skippedDecisions.length > 0
    ? {
        ...receipt,
        skippedDecisionKeys,
        skippedDecisions,
        coverage: { asked: questions.length, total: wanted.length, complete: false },
      }
    : receipt;
}

// BL-018 (SPEC FR-006): the bounded-question `ask` seam — one batch through
// the installed unic-decision CLI (the same adapter the shadow pass spawns).
// Shared by the fix-loop escalation (answer consumed) and the C89-005
// role-advice consult (answer recorded as suggest-only shadow). Every failure
// degrades to a typed 'unavailable' result → deterministic fallback, never a
// throw.
async function askUnicDecisionBatch({
  rootDir = process.cwd(),
  config = null,
  batch = null,
  spawnImpl = spawnSync,
} = {}) {
  try {
    const cliPath = process.env.UKIT_DECISION_CLI_PATH || UNIC_DECISION_CLI_PATH;
    const timeoutMs = Math.min(
      Math.max(500, (Number.isFinite(batch?.deadlineMs) ? batch.deadlineMs : 2000) + 1000),
      DECISION_SHADOW_TIMEOUT_CAP_MS + 1000,
    );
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
      return JSON.parse(spawned.stdout);
    }
    return { status: 'unavailable', fallbackCode: spawnFailureCode(spawned), answers: [] };
  } catch {
    return { status: 'unavailable', fallbackCode: 'adapter-spawn-failed', answers: [] };
  }
}

// Whether a `runtime-forensics` playbook file resolves through the registry —
// BL-023 owns the file; until it lands every install degrades to 'missing'
// and the lane-deepening still applies (SPEC §14).
async function runtimeForensicsRegistered({ projectRoot = null } = {}) {
  try {
    const records = await loadRegistry({ projectRoot, homeDir: os.homedir() });
    return records.some((record) => record?.frontmatterValid && record?.playbookId === 'runtime-forensics');
  } catch {
    return false;
  }
}
// BL-017: the detached pass skill-router.sh spawns per emitted route. Replays the stage-gated adapter batch from the
// persisted route state; receipts only, the deterministic route is never rewritten. Swallows every failure, exits 0.
async function runHookPathDecisionShadow({
  rootDir,
  statePath,
  targetFile = null,
} = {}) {
  try {
    const state = await readJson(statePath, null);
    const routeSummary = state?.routeSummary ?? null;
    if (!routeSummary || typeof routeSummary !== 'object') return;
    const config = await readMergedConfig(rootDir);
    const routingContext = {
      ...(state?.routingContext ?? {}),
      targetFile,
    };
    await runRouteDecisionShadow({
      rootDir,
      config,
      routeSummary,
      routingContext,
      routeFingerprint: state?.fingerprint ?? null,
      timeoutCapMs: DECISION_SHADOW_DETACHED_CAP_MS,
    });
    // V5-03/14: the hook already asked inline and cached a timely answer -> no second gateway call.
    if (!hasAcceptCachedResult(rootDir, routingContext?.lastExplicitUserPromptText ?? routingContext?.promptText ?? '')) {
      await refreshAcceptCache({ rootDir, config, routeSummary, routingContext });
    }
  } catch {
    // Detached child: a failed shadow pass is observable via decisions.tsv
    // fallback receipts or absence — never propagated.
  }
}

// Detached pass: ask the gateway (bounded by the decision deadline) and cache the accepted result.
async function refreshAcceptCache({ rootDir, config, routeSummary, routingContext }) {
  const stage = resolveDecisionPlaneStage(config);
  if (!resolveAcceptPolicy(config, stage).enabled) return;
  const promptText = routingContext?.lastExplicitUserPromptText ?? routingContext?.promptText ?? '';
  const batch = buildAcceptBatch({
    origin: 'detached',
    routeSummary,
    routingContext,
    deadlineMs: Math.min(Number.isFinite(config?.decisionPlane?.timeoutMs) ? config.decisionPlane.timeoutMs : 2000, DECISION_SHADOW_TIMEOUT_CAP_MS),
  });
  if (!batch) return;
  const controller = observeAcceptController(rootDir);
  const result = await askUnicDecisionBatch({ rootDir, config, batch });
  writeAcceptCachedResult(rootDir, promptText, result, controller);
}

// --- M04.1 resumable run emit (TASK-007, SPEC §5 FR-013..FR-015) --------------
// At route finalize, stage != 'off' persists/updates the C10 record under
// .ukit/storage/runs/<taskId>.json through resumable-run.mjs's fail-closed
// lock/journal path, then lands a bounded `resumable-run` pointer event on the
// execution ledger. Stage 'off' (or absent/malformed) returns null before any
// I/O — the route stays byte-identical. Every failure is advisory: routing never
// fails over run-state persistence.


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
// The adaptive-decomposition plan rides the record as ONE `decisions` entry
// (type 'decomposition'), replaced in place so replans never accumulate. Loop
// state (depth/attempts/seenFingerprints) lives in it, so a re-route of the same
// task reads it back and shouldDecompose refuses an unchanged split.
export function findDecompositionDecision(decisions) {
  return (Array.isArray(decisions) ? decisions : []).find((d) => d && typeof d === 'object' && d.type === 'decomposition') ?? null;
}
function mergeDecompositionDecision(decisions, decomposition) {
  if (!decomposition?.decompose) return decisions;
  const rest = decisions.filter((d) => !(d && typeof d === 'object' && d.type === 'decomposition'));
  return [...rest, { type: 'decomposition', ...decomposition }].slice(-12);
}

function buildResumableRunRecord({
  taskId,
  taskBoundary,
  routeSummary,
  previousRecord = null,
  sourceSnapshot,
  decomposition = null,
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
    decisions: mergeDecompositionDecision(previous?.decisions ?? [], decomposition),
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
  decomposition = null,
} = {}) {
  const stage = resolveResumableRunStage(config);
  if (stage === 'off') return null;
  // Greeting fast-path: a social turn starts no goal — never persist a
  // resumable run record (or ledger pointer) for one.
  if (routingContext?.greetingFastPath) return null;
  try {
    const taskBoundary = resumableTaskBoundary(routingContext);
    const taskId = resumableTaskId({ sessionId, taskBoundary });
    const fingerprint = await resumableRunSourceFingerprint(rootDir, { indexGeneratedAtMs });
    // The record bounds every snapshot string (512 chars); a long verification
    // fingerprint (e.g. lockfiles + Cargo policy files) is kept as its digest.
    const rawSource = String(projectVerification?.fingerprint ?? 'none');
    const sourceSnapshot = {
      source: rawSource.length > 256
        ? `sha256:${crypto.createHash('sha256').update(rawSource).digest('hex')}`
        : rawSource,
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
      decomposition,
    });
    const write = await writeResumableRun(rootDir, record, {
      signal,
      deadlineMs: deadlineMs ?? undefined,
      config: { continuity: { resumableRun: { stage } } },
    });
    const status = write.ok
      ? 'written'
      : (write.journaled ? 'journaled' : `skipped-${write.reason ?? 'unknown'}`);
    // TASK-007 (BL-009): playbook route fields ride the ledger row so
    // outcomes/audit can join the routed playbook for this run.
    const pointer = {
      taskId,
      taskBoundary,
      stage,
      status,
      playbookId: routeSummary?.playbookId ?? null,
      workGroup: routeSummary?.workGroup ?? null,
    };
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

// Runtime caller of the decomposition policy. Context size = newest provider usage in the
// transcript tail (high confidence); bytes/4 is only a LOW-confidence fallback that never
// auto-splits (no LLM, no tokenizer). Runs only when the stage is on and a transcript
// pointer exists; returns null otherwise. Pricing metadata comes from
// config.contextBudget.pricing when present — without it the 100K boundary is still
// used as the planning threshold (shouldDecompose default) but nothing is claimed
// about billing. Never throws.
export async function planAdaptiveDecomposition({ rootDir, config, routeSummary, routingContext, contextRecommendation, transcriptPath, sessionId }) {
  try {
    if (resolveResumableRunStage(config) === 'off' || routingContext?.greetingFastPath || !transcriptPath) return null;
    const st = await fs.stat(transcriptPath).catch(() => null);
    if (!st?.isFile()) return null;
    const preview = contextRecommendation?.preview ?? contextRecommendation ?? {};
    const primaryTargets = (preview.primaryTargets ?? []).filter((f) => typeof f === 'string').slice(0, 24);
    const relatedTests = (preview.relatedTests ?? []).filter((f) => typeof f === 'string').slice(0, 24);
    const fileTokens = {};
    for (const f of [...primaryTargets, ...relatedTests]) {
      const fst = await fs.stat(path.resolve(rootDir, f)).catch(() => null);
      if (fst?.isFile()) fileTokens[f] = Math.ceil(fst.size / 4);
    }
    let tailLines = [];
    try {
      const fh = await fs.open(transcriptPath, 'r');
      try {
        const len = Math.min(st.size, 512 * 1024);
        const buf = Buffer.alloc(len);
        await fh.read(buf, 0, len, st.size - len);
        tailLines = buf.toString('utf8').split('\n').filter(Boolean).slice(-200);
      } finally { await fh.close(); }
    } catch { /* fall back to the byte estimate */ }
    const estimate = estimateContextWindow({ tailLines, transcriptBytes: st.size });
    const taskBoundary = resumableTaskBoundary(routingContext);
    const taskId = resumableTaskId({ sessionId, taskBoundary });
    const resumed = await readResumableRun(rootDir, { taskId, taskBoundary });
    const previous = findDecompositionDecision(resumed.record?.decisions);
    const sharedFiles = new Set(primaryTargets).size < primaryTargets.length;
    const plan = buildDecompositionPlan({
      parentId: taskId,
      goal: String(routingContext?.lastExplicitUserPromptText ?? routingContext?.promptText ?? '').slice(0, 200),
      contextTokens: MIN_AUTO_SPLIT_CONFIDENCE.has(estimate.confidence) ? estimate.tokens : null,
      primaryTargets,
      relatedTests,
      fileTokens,
      acceptance: routeSummary?.executionContract?.completionEvidence ?? [],
      coupled: sharedFiles || primaryTargets.length < 2,
      pricing: config?.contextBudget?.pricing ?? null,
      previous,
    });
    if (!plan.decompose && plan.reason === 'unknown-size') {
      return { ...plan, reason: `low-confidence-estimate:${estimate.source}`, estimatedTokens: estimate.tokens };
    }
    return carryProgress(previous, { ...plan, estimateSource: estimate.source, estimateConfidence: estimate.confidence });
  } catch {
    return null;
  }
}

async function finalizeTaskRoute({
  rootDir = process.cwd(),
  commandNamespace = '.claude',
  preparedRoute,
  projectVerification = null,
  cachedContextResult = null,
  cachedVerificationPlan = null,
  // BL-018: injected decision/registrar seams — hook callers leave both null
  // (real adapter + real registry); tests stub them for deterministic lanes.
  escalationDecision = null,
  // C89 TASK-005: injected seam for the typed delegation-advice consult
  // ({ask, appendReceipt, override}); absent → the real unic-decision CLI
  // spawn when the decision plane is enabled, else a typed local outcome.
  roleAdviceDecision = null,
  useIndexedContext = true,
  previousContextSnapshot = null,
  recentOutputSnapshot = null,
  previousRouteSummary = null,
  escalationConfig = null,
  sessionId = null,
  indexGeneratedAtMs = null,
  // BL-013: precomputed bounded history struct from the caller's transcript
  // extraction — merged into the route record additively + decisions.tsv.
  historySignals = null,
  transcriptPath = null,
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
        autonomyLevel: resolveAutonomyLevel(escalationConfig),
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
    historySignals,
  });
  // TASK-007 (BL-009): playbook resolution rides the same route signals —
  // the registry degrades to playbookId: null + reason and never blocks the
  // route. Same merge the hook performs via mergeResolverFields. A greeting
  // fast-path route skips the registry scan entirely: no playbook can claim a
  // social turn, so the route records the skip honestly (reason 'greeting').
  try {
    if (routingContext.greetingFastPath) {
      routeSummary.playbookId = null;
      routeSummary.workGroup = null;
      routeSummary.playbookReason = 'greeting';
      routeSummary.playbookLoad = null;
      delete routeSummary.path;
      delete routeSummary.fastPathKind;
    } else {
      const playbookResolution = await resolvePlaybookRoute({
        promptText: routingContext.promptText,
        commandText: routingContext.commandText,
        targetFile: routingContext.targetFile ?? null,
        executionMode: routingContext.executionMode ?? null,
        intentMode: routingContext.intentMode ?? null,
        escalationTriggers: routeSummary?.escalationTriggers ?? [],
        projectRoot: absoluteRoot,
        homeDir: os.homedir(),
      });
      routeSummary.playbookId = playbookResolution.playbookId;
      routeSummary.workGroup = playbookResolution.workGroup;
      routeSummary.playbookReason = playbookResolution.reason;
      routeSummary.playbookLoad = playbookResolution.playbookLoad;
      routeSummary.playbookFile = playbookResolution.file ?? null;
      routeSummary.playbookCandidates = Array.isArray(playbookResolution.candidates) ? playbookResolution.candidates : null;
      // BL-010 (ARCH Task Contract): `path` = direct|handoff; `fastPathKind` is
      // the ARCH `none|small-feature|bug-fix` enum — named Kind because
      // routeSummary.fastPath already carries the FR-004 eligibility object.
      // Keys land only when a routing-table row claimed the prompt (workGroup
      // non-null) — identical key-presence to deriveTaskRoute so schema-off /
      // no-match routes never grow stray keys.
      if (playbookResolution.workGroup != null) {
        routeSummary.path = playbookResolution.path;
        routeSummary.fastPathKind = playbookResolution.fastPath;
      } else {
        delete routeSummary.path;
        delete routeSummary.fastPathKind;
      }
    }
  } catch {
    routeSummary.playbookId = null;
    routeSummary.workGroup = null;
    routeSummary.playbookReason = 'registry-error';
    routeSummary.playbookLoad = null;
    delete routeSummary.path;
    delete routeSummary.fastPathKind;
  }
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
  // BL-019 (SPEC FR-001): fold the persisted measured map into the route —
  // measuredTier is always emitted (nullable); the authoritative modelTier
  // follows the map ONLY when tier-map.json says 'promote'. Runs before the
  // escalation re-derives tierLane so the printed lane reflects the final
  // tier; never throws (absent/corrupt artifact → static stays).
  await applyMeasuredTier({ projectRoot: absoluteRoot, routeSummary });
  applyEscalationToRouteSummary(routeSummary, {
    config: escalationConfig,
    targetFile: routingContext.targetFile ?? null,
    rootDir: absoluteRoot,
    sessionId,
  });
  // BL-018: fix-loop escalation, after the tier bump so both fallbacks coexist. The fingerprint is taken before the
  // escalation adds its fields, so it equals the one createSharedRouteState persists.
  const routeFingerprint = buildRouteStateFingerprint({
    activeSkills,
    routingContext,
    previousContext: previousContextSnapshot,
    recentOutput: recentOutputSnapshot,
    routeSummary,
  });
  const laneEscalationDue = isFixLoopEscalationDue({
    historySignals: routeSummary.historySignals,
    config: escalationConfig,
  });
  if (laneEscalationDue) {
    await applyFixLoopEscalation({
      routeSummary,
      routingContext,
      previousRouteSummary,
      routeFingerprint,
      config: escalationConfig,
      ask: escalationDecision?.ask
        ?? (({ batch }) => askUnicDecisionBatch({
          rootDir: absoluteRoot,
          config: escalationConfig,
          batch,
        })),
      appendReceipt: escalationDecision?.appendReceipt
        ?? ((receipt) => appendDecisionReceipt(absoluteRoot, receipt)),
      runtimeForensicsPresent: escalationDecision?.runtimeForensicsPresent
        ?? await runtimeForensicsRegistered({ projectRoot: absoluteRoot }),
    });
  }
  // ledger's typed receipt writer (consumed signature, ledger unchanged).
  // Emitted only when extraction actually ran on a transcript pointer — a
  // route with no transcript (missing-transcript-path) stays byte-identical:
  // no receipt, no history row. A real but unreadable transcript still lands
  // a degraded receipt so coverage is measurable. Never carries text.
  if (routeSummary.historySignals && routeSummary.historySignals.reason !== 'missing-transcript-path') {
    try {
      const hist = routeSummary.historySignals;
      await appendDecisionReceipt(absoluteRoot, {
        kind: 'shadow',
        boundary: 'route-history',
        stage: 'deterministic',
        outcomeClass: hist.degraded ? 'degraded' : 'ok',
        checkpoint: `hist prior=${hist.priorAttemptCount ?? 0} loop=${hist.fixLoopCount ?? 0} reask=${hist.sameSymptomReask ? 'yes' : 'no'} corrections=${hist.correctionEvents ?? 0}`,
        latencyClass: 'fast',
        decisionKeys: ['history.signals'],
        agreement: 'n/a',
        fallbackCode: hist.degraded ? (hist.reason ?? 'degraded') : null,
      });
    } catch {
      // Receipt loss is advisory — never fail the route over telemetry.
    }
  }
  appendRiskEscalationSegment(routeSummary);
  // M07 (TASK-005): stage-gated decision-plane shadow call. 'off' → null and
  // nothing else happens (byte-identical route); any other stage → bounded
  // adapter batch, redacted receipt attached additively, decisions.tsv row.
  const decisionShadow = await runRouteDecisionShadow({
    rootDir: absoluteRoot,
    config: escalationConfig,
    routeSummary,
    routingContext,
    inline: true,
    routeFingerprint: routeFingerprint ?? routeSummary?.routeFingerprint ?? null,
  });
  if (decisionShadow) {
    routeSummary.decisionPlane = decisionShadow;
  }
  // v4 M3 S3: accept path (no-op unless decisionPlane.accept.enabled at canary/default stage).
  // V5-03/14: this helper path can await, so a cache miss is filled inline (bounded by the
  // decision deadline; every failure keeps the deterministic value) -> applied the SAME turn.
  // The hook path asks inline too (bounded by its remaining deadline, decision-accept-route.mjs).
  if (escalationConfig?.decisionPlane?.accept?.inline !== false
    && resolveAcceptPolicy(escalationConfig, resolveDecisionPlaneStage(escalationConfig)).enabled
    && !hasAcceptCachedResult(absoluteRoot, routingContext?.lastExplicitUserPromptText ?? routingContext?.promptText ?? '')) {
    try {
      await refreshAcceptCache({ rootDir: absoluteRoot, config: escalationConfig, routeSummary, routingContext });
    } catch {
      // deterministic route stands
    }
  }
  await applyRouteDecisionAccept({
    rootDir: absoluteRoot,
    config: escalationConfig,
    routeSummary,
    promptText: routingContext?.lastExplicitUserPromptText ?? routingContext?.promptText ?? '',
  })?.logged;
  stampPlanRouting(routeSummary, activeSkills);
  // C89 TASK-005 (SPEC §6 FR-04): typed delegation advice consult — the
  // optional unic-decision round only ever answers the owner-bounded role
  // question through the installed CLI; the deterministic fields the route
  // already carries stay authoritative, every failure records a typed
  // advice.model outcome, and the decisions.tsv row lands via
  // appendDecisionReceipt (never silent).
  if (routeSummary?.delegationAdvice) {
    try {
      const roleAdviceAsk = roleAdviceDecision?.ask
        ?? (resolveDecisionPlaneStage(escalationConfig) !== 'off'
          ? (({ batch }) => askUnicDecisionBatch({
              rootDir: absoluteRoot,
              config: escalationConfig,
              batch,
            }))
          : null);
      await applyRoleAdviceConsult({
        routeSummary,
        config: escalationConfig,
        ask: roleAdviceAsk,
        appendReceipt: roleAdviceDecision?.appendReceipt
          ?? ((receipt) => appendDecisionReceipt(absoluteRoot, receipt)),
        override: roleAdviceDecision?.override ?? null,
      });
    } catch {
      // Advisory consult — never fail or mutate the route over a shadow ask.
    }
  }
  // M04.1 (TASK-007): stage-gated resumable-run emit. 'off' → null and nothing
  // else happens (byte-identical route); any other stage → the C10 record is
  // persisted/updated under .ukit/storage/runs/ and a bounded pointer lands on
  // the execution ledger. The pointer rides routeSummary.resumableRun so the
  // shared route state carries the taskId reinject-context resumes from.
  const decomposition = await planAdaptiveDecomposition({
    rootDir: absoluteRoot,
    config: escalationConfig,
    routeSummary,
    routingContext,
    contextRecommendation,
    transcriptPath,
    sessionId,
  });
  if (decomposition?.decompose) {
    routeSummary.decompositionPlan = decomposition;
  }
  const resumableRun = await emitResumableRun({
    decomposition,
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

// Playbook delivery: Codex/omp/print consumers read stdout, not files — an
// absolute path alone was never followed, so the body prints with the route.
// Read here (print-only copy) so persisted state never carries the body;
// trivial routes get no playbook (instructions: trivial edits need none).
async function withPlaybookBody(state) {
  try {
    const summary = state?.routeSummary;
    if (!summary?.playbookId || !summary.playbookFile || state?.routingContext?.taskType === 'trivial') return state;
    const playbookBody = await readRegistryPlaybookBody(summary.playbookFile);
    return playbookBody ? { ...state, routeSummary: { ...summary, playbookBody } } : state;
  } catch {
    return state;
  }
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
  // BL-013: bounded history line — counters/enums only, never transcript text.
  // Printed whenever extraction ran (a degraded struct still reports honestly).
  if (state.routeSummary?.historySignals) {
    const hist = state.routeSummary.historySignals;
    console.log(
      `history: prior=${hist.priorAttemptCount ?? 0}`
      + ` loop=${hist.fixLoopCount ?? 0}`
      + ` reask=${hist.sameSymptomReask ? 'yes' : 'no'}`
      + ` corrections=${hist.correctionEvents ?? 0}`
      + (hist.degraded ? ` degraded=${hist.reason ?? 'unknown'}` : ''),
    );
  }
  console.log(`summary: ${compactSummary}`);
  const plan = state.routeSummary?.decompositionPlan;
  if (plan?.decompose) {
    console.log(`plan: decomposed into ${plan.tasks.length} steps (est ${plan.estimatedTokens} tok, savings ${plan.costs?.savingsRatio}) — dispatch each scoped subtask to a subagent with only its files + handoff, then integrate`);
    const doneIds = new Set(plan.done ?? []);
    for (const t of plan.tasks) console.log(`  - ${t.id}: ${t.files.join(', ') || 'integration'} deps=[${t.deps.join(',')}]${doneIds.has(t.id) ? ' DONE' : ''} — start the Agent prompt with "[ukit-subtask ${t.id}]"`);
  }
  if (state.routeSummary?.executionContract?.modelTier) {
    console.log(`modelTier: ${state.routeSummary.executionContract.modelTier}`);
  }
  if (state.routeSummary?.tierLane?.instruction) {
    console.log(`tierLane: ${state.routeSummary.tierLane.instruction}`);
    if (state.routeSummary.tierLane.delegationRequired === true && state.taskInstanceId) {
      console.log(`handback: start each worker prompt with "[ukit-task ${state.taskInstanceId}]" so its result binds to this task`);
    }
  }
  if (state.routeSummary?.escalatedTier) {
    console.log(`escalatedTier: ${state.routeSummary.escalatedTier}`);
    if (state.routeSummary.escalationReason) {
      console.log(`escalationReason: ${state.routeSummary.escalationReason}`);
    }
  }
  // BL-018: the deeper lane surface — 'blocked' is the exhaustion verdict,
  // otherwise a lane from FIX_LOOP_LANE_CANDIDATES.
  if (state.routeSummary?.escalatedLane) {
    console.log(`escalatedLane: ${state.routeSummary.escalatedLane}`);
    if (state.routeSummary.escalateReason) {
      console.log(`escalateReason: ${state.routeSummary.escalateReason}`);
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
  for (const skill of Array.isArray(state.activeSkills) ? state.activeSkills : []) {
    const firstSteps = ROUTE_CATALOG.find((entry) => entry.id === skill?.id)?.firstSteps;
    if (firstSteps) console.log(firstSteps);
  }
  if (helperDisplay) {
    console.log(`helper: ${helperDisplay}`);
  }
  // v3 advisory blocks (SPEC-playbook-todo / SPEC-principle-index / SPEC-model-roles):
  // additive stdout text, byte-stable for unchanged config.
  // TASK-007 (BL-009): playbook surface — the instruction-mediated load cue
  // Codex and print consumers read. playbookId only prints when a playbook
  // resolved; the degrade reason stays machine-side on the route record.
  const trivialRoute = state.routingContext?.taskType === 'trivial';
  if (state.routeSummary?.playbookId && !trivialRoute) {
    console.log(`playbook: ${state.routeSummary.playbookId} — copy its numbered steps verbatim as your first todos; skipped steps keep skip:<reason>, non-applicable keep n/a:<reason>; If the prompt also asks for another stage (e.g. fix then release/deploy/migrate), Read that playbook too and fold its check/evidence steps into the same todo list; repo-specific steps follow the repo's own process.`);
    if (state.routeSummary.playbookBody) {
      console.log(`<ukit-playbook id="${state.routeSummary.playbookId}">\n${state.routeSummary.playbookBody}\n</ukit-playbook>`);
    } else if (state.routeSummary.playbookFile) {
      console.log(`playbookFile: ${state.routeSummary.playbookFile}`);
    }
  } else if (!trivialRoute && state.routeSummary?.playbookReason === 'ambiguous-route' && Array.isArray(state.routeSummary.playbookCandidates)) {
    const candidates = state.routeSummary.playbookCandidates.filter((id) => id && id !== 'handoff-cycle').slice(0, 4);
    if (candidates.length > 1) {
      console.log(`playbook candidates: ${candidates.join(', ')} — the primary-intent one drives; Read ${path.join(os.homedir(), '.ukit', 'playbooks')}/<id>.md for each and fold the others' check/test/evidence steps into one todo list`);
    }
  }
  // The injected playbook body supersedes the lane workflow policy — printing
  // both would duplicate the step list (token waste, conflicting steps).
  const playbookDelivered = Boolean(state.routeSummary?.playbookId && state.routeSummary?.playbookBody);
  if (!playbookDelivered && state.routeSummary?.workflowPolicyName) {
    console.log(`workflow: ${state.routeSummary.workflowPolicyName} — copy steps verbatim into your todo list; skipped steps keep skip:<reason>`);
  }
  if (!playbookDelivered && state.routeSummary?.workflowPolicy) {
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
  autonomyLevel = 'balanced',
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
        autonomyLevel,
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
  autonomyLevel = 'balanced',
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
        autonomyLevel,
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

export async function readAutoRouteFlag(rootDir) {
  try {
    const cfg = JSON.parse(await fs.readFile(path.join(rootDir, '.ukit', 'storage', 'config.json'), 'utf8'));
    return cfg?.techIntel?.autoRoute !== false;
  } catch {
    return true;
  }
}

async function selectActiveSkills({ rootDir, promptText, commandText, targetFile, intentMode = null }) {
  const routeSignals = {
    promptRawText: String(promptText || '').toLowerCase(),
    promptNormalizedText: buildNormalizedRouteSignalText(promptText),
    commandRawText: String(commandText || '').toLowerCase(),
    commandNormalizedText: buildNormalizedRouteSignalText(commandText),
    fileText: String(targetFile || '').toLowerCase(),
  };
  const autoRoute = await readAutoRouteFlag(rootDir);
  const customEntries = await loadCustomSkillEntries(rootDir, ROUTE_CATALOG.map((entry) => entry.id));
  const scoredEntries = [...ROUTE_CATALOG, ...customEntries]
    .filter((entry) => !entry.requiresConfig || autoRoute)
    .map((entry) => scoreSkillRouteEntry(entry, routeSignals))
    .filter((entry) => entry.score > 0)
    .filter((entry) => shouldKeepRouteEntryForIntent(entry, intentMode))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  // FR-004: a classified advisor/reference/replan hand-off always loads
  // advisor-plan, even when no catalog signal fired. It takes the FIRST of the
  // MAX_ACTIVE_ROUTE_SKILLS slots; the best-scoring other route fills the second.
  const advisorKind = classifyAdvisorRequest({ promptText, commandText });
  const advisorCatalogEntry = advisorKind
    ? ROUTE_CATALOG.find((entry) => entry.id === 'advisor-plan')
    : null;
  // A catalog-only advisor-plan hit on an implementation order ("implement the
  // advisor plan in docs/plan.md") must not load a planning-only skill.
  const dropCatalogAdvisor = !advisorKind
    && hasMutationOrder({ promptText, commandText })
    && !/\b(?:planning[- ]only|plan[- ]only)\b|\b(?:turn|convert|translate|break(?: down)?|distill)\b.{0,48}\b(?:into|to)\b.{0,16}\b(?:plan|tasks?|ledger)\b/i.test(String(promptText ?? ''));
  const candidates = advisorCatalogEntry
    ? [
        scoreSkillRouteEntry(advisorCatalogEntry, routeSignals),
        ...scoredEntries.filter((entry) => entry.id !== 'advisor-plan'),
      ]
    : dropCatalogAdvisor
      ? scoredEntries.filter((entry) => entry.id !== 'advisor-plan')
      : scoredEntries;
  const active = [];

  for (const entry of candidates) {
    if (await pathExists(path.join(rootDir, entry.path))) {
      active.push(entry);
      if (active.length >= MAX_ACTIVE_ROUTE_SKILLS) {
        break;
      }
    }
  }

  return active.map(({ order, ...rest }) => rest);
}

export function shouldKeepRouteEntryForIntent(entry, intentMode) {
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

export function deriveSkillPriorityBoost(skillId, routeSignals = {}) {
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

  // uiux is a design layer: when the prompt's primary domain is non-visual (tests, containers, documents,
  // root-cause tracing, library research) and carries no design intent, it must not take a route slot from
  // the domain skill. Explicit design words always keep it.
  if (
    skillId === 'uiux'
    && /\b(docker|dockerfile|compose|containeri[sz]e|pdf|docx|xlsx|pptx|spreadsheet|stack trace|root cause|compare .{1,40} vs|test|tests|coverage|spec)\b/.test(rawPromptSignals)
    && !/\b(design|redesign|restyle|polish|visual|look and feel|looks?|layout|responsive|dashboard|screen|accessibility|a11y|wcag|theme|dark mode|styling|giao dien|man hinh|dep hon|lam dep)\b/.test(combinedPromptSignals)
  ) {
    return -6;
  }

  // Generic UI words (page, form, menu, css, component) also name backend, CLI, build and docs things
  // ("items per page", "form-data", "menu subcommand", "CSS minification step"). With such a domain noun and
  // no explicit UI intent, uiux yields the slot to the domain skill.
  if (
    skillId === 'uiux'
    && /\b(endpoints?|apis?|cli|subcommands?|command[- ]line|flags?|cache|redis|webpack|rollup|esbuild|build (?:step|script|pipeline)|bundl(?:e|er|ing)|minif\w*|form-data|multipart|per page|database|db|migrations?|sql|query|queries|schema|cron|queue|workers?|server|backend|readme|docs|documentation|changelog|logging|logger|loaders?|(?:di|ioc|dependency injection) container|node\.?js|in node)\b/i.test(rawPromptSignals)
    && !/\b(design|redesign|restyle|polish|look and feel|looks?|layout|responsive|dashboard|screen|toolbar|modal|dialog|drawer|sidebar|navbar|buttons?|toasts?|dropdowns?|popovers?|tooltips?|menu (?:item|button|bar)|skeletons?|spinners?|loading (?:state|indicator)|empty state|(?:admin|settings|side|detail|split) panel|theme toggle|toggle (?:button|switch)|inline (?:error|validation)|(?:input|text|form) fields?|field errors?|under each field|(?:in|on) the form|form inline|checkbox(?:es)?|tabs?|badges?|(?:table|list|card|form) component|pagination controls|data table|table view|ui|ux|user interface|accessibility|a11y|wcag|dark mode|styling|giao dien|man hinh|dep hon|lam dep|(?:settings|management|landing|admin|detail|details|list|login|sign[- ]?up|profile|home|account|checkout|search|report|customers?|employees?|orders?|products?|pricing) page|(?:login|sign[- ]?up|contact|checkout|search|registration|edit|create|settings) form)\b/i.test(combinedPromptSignals)
  ) {
    return -6;
  }

  // An explicit opt-out of UI work ("no UI changes", "backend only", "khong doi giao dien") wins unless the
  // rest of the prompt still carries its own design intent.
  if (skillId === 'uiux') {
    const uiOptOut = /\b(?:(?:no|without|zero)\s+(?:ui|ux|frontend|front-end|user interface|visual|styling|design)(?:\s+(?:changes?|work|edits?))?|(?:do not|don'?t|not)\s+(?:touch|change|modify|edit)\s+(?:the\s+)?(?:ui|ux|frontend|front-end|user interface|styling|design)|(?:backend|server|api)[- ]only|khong (?:doi|sua|dong vao|thay doi|cham vao) (?:ui|giao dien))\b/gi;
    const optOuts = combinedPromptSignals.match(uiOptOut) || [];
    if (optOuts.length) {
      // The normalizer's alias line drops the negation ("khong doi giao dien" -> "doi giao dien ui"), so the
      // opted-out object words are stripped everywhere before looking for remaining design intent.
      const objects = optOuts.map((m) => (m.match(/(visual|styling|design)(?:\s+(?:changes?|work|edits?))?$/i) || [])[1]).filter(Boolean);
      const objectRe = new RegExp(`\\b(?:giao dien|user interface|interface|front-?end|ui|ux${objects.map((o) => `|${o}`).join('')})\\b`, 'gi');
      const rest = combinedPromptSignals.replace(uiOptOut, ' ').replace(objectRe, ' ');
      if (!/\b(design|redesign|restyle|polish|visual|look and feel|looks?|layout|responsive|dashboard|screen|accessibility|a11y|wcag|theme|dark mode|styling|giao dien|man hinh|dep hon|lam dep)\b/i.test(rest)) {
        return -50; // explicit opt-out: the prompt's own UI words are the opted-out object, never activation
      }
    }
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

export function getSignalTexts(signalType, routeSignals = {}) {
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
    if (/\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix|timeout)\b/.test(lower.replace(/\b(?:throw|raise|emit|reject|return|log|show|surface)(?:s|es|ing)?\s+(?:an?\s+|the\s+)?(?:[a-z-]+\s+){0,2}[a-z]*(?:error|exception)s?\b/g, ' '))) {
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

export function hasStatusUpdateSignal(lower, raw) {
  return /\b(update|refresh|write|sync|record|capture|summarize|summarise).{0,64}\b(status\.md|project status|current state|next candidates|session state)\b/.test(lower)
    || /\b(status\.md|project status).{0,64}\b(update|refresh|write|sync|record|capture|summarize|summarise)\b/.test(lower)
    || /\b(wrap up|handoff|end this session|ending this session|session summary|before final)\b/.test(lower)
    || /\b(cap nhat|ghi lai|tong ket|chot session|ban giao).{0,64}\b(status|trang thai|viec tiep theo)\b/.test(lower)
    || /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,64}\b(status|trạng thái|việc tiếp theo)\b/.test(raw);
}

export function hasHandoffSignal(lower, raw) {
  return /\bukit:handoff\b/.test(raw)
    || /\b(ai handoff|handoff phase|handoff mode|clear handoff|update handoff|start handoff|handoff clear)\b/.test(lower)
    || /\b(brainstorm|idea dump|ideas?).{0,80}\b(handoff|tasks?|taskify|split|breakdown)\b/.test(lower)
    || /\b(handoff|tasks?|taskify|split|breakdown).{0,80}\b(brainstorm|idea dump|ideas?)\b/.test(lower)
    || /(?<![A-Za-z0-9_])(gom|chia|tach|tách|lên|len|xóa|clear|dọn).{0,80}(?<![A-Za-z0-9_])(idea|ý tưởng|y tuong|task|công việc|cong viec|handoff)(?![A-Za-z0-9_])/.test(raw)
    || /\b(bàn giao|ban giao).{0,80}\b(ai|task|công việc|cong viec)\b/.test(raw);
}

export function hasHandoffClearSignal(lower, raw) {
  return /\b(clear handoff|handoff clear|dọn handoff|xóa handoff|reset handoff|compact handoff)\b/.test(lower)
    || (/\bukit:handoff\b/.test(raw) && /\b(clear|dọn|xóa|reset|compact)\b/.test(lower));
}

export function hasOpenEndedStatusSignal(lower, raw) {
  return /\b(what next|what is next|what's next|next step|next steps|project status|current status|where are we|continue|continue from last session|roadmap|status\.md|task queue|tasks\.md|next queued task|pick next task|work from tasks)\b/.test(lower)
    || /\b(lam gi tiep|buoc tiep theo|tiep theo lam gi|lam tiep|dang o dau|trang thai project|tinh trang project|task tiep theo|viec tiep theo trong tasks)\b/.test(lower)
    || /(?<![A-Za-z0-9_])(làm gì tiếp|bước tiếp theo|tiếp theo làm gì|làm tiếp|đang ở đâu|trạng thái project|tình trạng project|task tiếp theo|việc tiếp theo trong tasks)(?![A-Za-z0-9_])/.test(raw);
}

export function hasTaskQueueNextSignal(lower, raw) {
  return /\b(task queue|tasks\.md|next queued task|pick next task|work from tasks|next task from tasks|ready for ai)\b/.test(lower)
    || /\b(task tiếp theo|việc tiếp theo trong tasks|làm task trong tasks|lấy task tiếp theo)\b/.test(raw);
}

export function hasConcreteTaskSignal(lower, raw, targetFile, { taskQueueNext = false } = {}) {
  if (targetFile && !isStatusFileTarget(targetFile) && !(taskQueueNext && isTasksFileTarget(targetFile))) {
    return true;
  }

  return /\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix|implement|build|create|add|ship|deliver|refactor|integrate|integration|scaffold|feature|update|change|modify|inject|apply|review|audit|diff|pr feedback|code review|auth|login|api|endpoint|test|spec)\b/.test(lower)
    || /(?<![A-Za-z0-9_])(sửa|đổi|thay|chỉnh|fix|lỗi|bug|debug|implement|cài|thêm|review|kiểm tra|soát|đăng nhập)(?![A-Za-z0-9_])/.test(raw);
}

export function hasDocsSpecificTaskSignal(lower, raw, targetFile, { taskQueueNext = false } = {}) {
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

export function hasExplicitStatusUpdateSignal(lower, raw) {
  return /\b(update|refresh|write|sync|record|capture|summarize|summarise).{0,64}\b(status\.md|project status|current state|next candidates|session state)\b/.test(lower)
    || /\b(status\.md|project status).{0,64}\b(update|refresh|write|sync|record|capture|summarize|summarise)\b/.test(lower)
    || /\b(cap nhat|ghi lai|tong ket|chot session|ban giao).{0,64}\b(status|trang thai|viec tiep theo)\b/.test(lower)
    || /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,64}\b(status|trạng thái|việc tiếp theo)\b/.test(raw);
}

export function mentionsTargetDoc(lower, targetName) {
  if (!targetName) {
    return false;
  }

  const escaped = targetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const withoutExt = escaped.replace(/\\\.md$/i, '');
  return new RegExp(`\\b(?:${escaped}|${withoutExt})\\b`, 'i').test(lower);
}

export function isStatusFileTarget(targetFile) {
  return /(?:^|\/)docs\/STATUS\.md$|(?:^|\/)STATUS\.md$/i.test(String(targetFile || ''));
}

export function isTasksFileTarget(targetFile) {
  return /(?:^|\/)docs\/TASKS\.md$|(?:^|\/)TASKS\.md$/i.test(String(targetFile || ''));
}

export function isDocsTarget(targetFile) {
  const normalized = String(targetFile || '').replaceAll('\\', '/');
  return /(?:^|\/)docs\/.+\.md$|(?:^|\/)(?:README|CHANGELOG|AGENTS|CLAUDE|STATUS)\.md$/i.test(normalized);
}

export function shouldUseIndexedContext({ activeSkills = [], targetFile = null } = {}) {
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

export function isStandaloneNonIndexedTarget(primarySkill, targetFile) {
  if (typeof targetFile !== 'string' || !targetFile.trim()) {
    return false;
  }

  const normalized = targetFile.replaceAll('\\', '/');
  if (primarySkill?.id === 'docker-packaging') {
    return /(?:^|\/)(?:Dockerfile|docker-compose(?:\.ya?ml)?|compose\.ya?ml|\.dockerignore)$/i.test(normalized);
  }

  return false;
}

export function isCodeIndexedTarget(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return false;
  }

  const normalized = filePath.replaceAll('\\', '/');
  if (/\.(?:[cm]?js|jsx|tsx?|vue|py|rb|go|rs|java|kt|swift|php|cs|c|cc|cpp|cxx|h|hpp|m|mm|scala|sh|bash|zsh|sql|psql|css|scss|sass|less|html|xml|json|ya?ml|toml)$/i.test(normalized)) {
    return true;
  }

  return /(?:^|\/)(?:src|test|tests|app|lib|components|pages|screens|layouts|composables|api|routes?|controllers?|services?|db|database|migrations?|prisma|SQL)\//i.test(normalized);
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

export function deriveDelegationRecommendation({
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
// --- C89 TASK-005 (SPEC §6 FR-04, §11): typed delegation advice (shadow) ------
// Lockstep mirror of src/index/taskRouting.js — wraps the single route owner
// (deriveDelegationRecommendation above); never a second router, never a
// spawn path. Gated on `subagentOrchestrator.roleAdvice.stage`
// ('off'/malformed → null, zero cost); any other stage emits the typed
// advisory struct. The optional unic-decision consult
// (applyRoleAdviceConsult) only ever answers an owner-bounded enum question;
// deterministic fields stay authoritative and every failure records a typed
// outcome on advice.model — never silent.
const DELEGATION_ADVICE_POLICY_VERSION = 'role-advice.v1';
const DELEGATION_ADVICE_DECISION_KEY = 'route.delegation-role.v1';
// SPEC §6 initial role vocabulary — maps onto existing frontmatter agents,
// no new agent file (retriever/reviewer reserved for role-bearing lanes;
// C89-006 consumes role+contextMode only as advisory unless host-verified).
const DELEGATION_ADVICE_ROLES = Object.freeze(['retriever', 'reasoner', 'reviewer']);
const DELEGATION_ADVICE_CONTEXT_MODES = Object.freeze(['isolated', 'curated']);

// Delegation hint → {role, contextMode, reasonCode}. The owner hints all carry
// reasoning work; the noisy debug lane needs isolation from the noisy loop,
// the plan/feature lanes need the curated indexed bundle.
const DELEGATION_HINT_ROLES = Object.freeze({
  'ukit-small-task-maintainer': { role: 'reasoner', contextMode: 'isolated', reasonCode: 'small-task-maintenance' },
  'subagent-driven-development': { role: 'reasoner', contextMode: 'curated', reasonCode: 'planned-batch-execution' },
  'bug-debugger': { role: 'reasoner', contextMode: 'isolated', reasonCode: 'noisy-debug-loop' },
  'feature-implementer': { role: 'reasoner', contextMode: 'curated', reasonCode: 'broad-implementation-lane' },
});

// Mirror of runtimeConfig.js resolveSubagentOrchestratorStage — resolves
// `subagentOrchestrator.<key>.stage`; absent/malformed config or a bad key
// resolves 'off' so a bad config can never promote a slice.
function resolveSubagentOrchestratorStage(config = null, key = 'telemetry') {
  if (typeof key !== 'string' || key.trim() === '') return 'off';
  const node = config?.subagentOrchestrator?.[key];
  const stage = node?.stage;
  return ROUTE_SCHEMA_STAGES.has(stage) ? stage : 'off';
}

/**
 * Typed delegation advice (SPEC §6 FR-04). Reads the deterministic
 * `deriveDelegationRecommendation` verdict and annotates it as the typed
 * shadow receipt {delegate, role, contextMode, confidence, reasonCodes,
 * policyVersion, enforcement} — plus the audit fields hint/stage.
 *
 * `enforcement` is 'advisory' on every shipped host: this lane never spawns
 * and C89-006 owns the host-capability check that could one day mark a lane
 * 'enforced'. Trivial work resolves local by the deterministic fast path —
 * the same `null` the owner returns, typed.
 *
 * @returns {object|null} null when the roleAdvice stage is off/malformed.
 */
export function deriveTypedDelegationAdvice({
  activeSkills = [],
  routingContext = {},
  contextRecommendation = null,
  verificationRecommendation = null,
  autonomyLevel = 'balanced',
  riskFloor = null,
  config = null,
} = {}) {
  const stage = resolveSubagentOrchestratorStage(config, 'roleAdvice');
  if (stage === 'off') {
    return null;
  }

  const recommendation = deriveDelegationRecommendation({
    activeSkills,
    routingContext,
    contextRecommendation,
    verificationRecommendation,
    autonomyLevel,
  });

  const hint = recommendation?.hint ?? null;
  const reasonCodes = [];
  if (routingContext.taskType === 'trivial') {
    reasonCodes.push('trivial-fast-path');
  } else if (hint && DELEGATION_HINT_ROLES[hint]) {
    reasonCodes.push(DELEGATION_HINT_ROLES[hint].reasonCode);
  } else if (recommendation) {
    reasonCodes.push('owner-recommendation');
  } else {
    reasonCodes.push('no-delegation-signal');
  }
  if (riskFloor?.floor === 'high-risk') {
    reasonCodes.push('risk-floor-high-risk');
  }

  const delegate = hint !== null;
  let role = null;
  let contextMode = null;
  if (delegate) {
    if (routingContext.executionMode === 'review-release') {
      // SPEC §6: reviewer lanes default isolated — the reviewer receives the
      // task requirements/diff/tests/evidence, not implementer narrative.
      role = 'reviewer';
      contextMode = 'isolated';
      reasonCodes.push('review-release-lane');
    } else {
      const mapped = DELEGATION_HINT_ROLES[hint] ?? { role: 'reasoner', contextMode: 'curated' };
      role = mapped.role;
      contextMode = mapped.contextMode;
    }
  }

  const confidence = routingContext.taskType === 'trivial'
    ? 0.95
    : delegate ? 0.9 : 0.6;

  return {
    delegate,
    role,
    contextMode,
    confidence,
    reasonCodes,
    policyVersion: DELEGATION_ADVICE_POLICY_VERSION,
    enforcement: 'advisory',
    stage,
    hint,
  };
}

export function delegationRiskFloorSignals(routeSummary) {
  const codes = routeSummary?.riskFloor?.codes;
  return Array.isArray(codes) ? codes : [];
}

/**
 * Optional bounded consult + recorded override for the typed advice (SPEC §6).
 * The unic-decision question is one owner-bounded choice over the role
 * shortlist — enum-only, redacted, never tools/spawn. Any auth rejection,
 * timeout, invalid or off-shortlist answer lands on `advice.model` as a typed
 * outcome; the deterministic fields are never rewritten and no receipt write
 * is silent (appendReceipt seam fires whenever a consult ran).
 *
 * The main-agent override is recorded verbatim (role + reason) when the role
 * is in the enum — stored for the later accepting lane; it never mutates the
 * deterministic advice. The hard risk floor is deterministic state on the
 * advice itself, so conflicting model noise can never flip a local route.
 *
 * Returns true when the route was annotated (a consult ran or an override was
 * recorded); false when no advice exists or the consult never ran.
 */
export async function applyRoleAdviceConsult({
  routeSummary = null,
  config = null,
  ask = null,
  appendReceipt = null,
  override = null,
  now = () => Date.now(),
} = {}) {
  const advice = routeSummary?.delegationAdvice;
  if (!advice || typeof advice !== 'object') {
    return false;
  }

  if (override && typeof override === 'object'
    && DELEGATION_ADVICE_ROLES.includes(override.role)
    && typeof override.reason === 'string' && override.reason.trim()) {
    advice.override = { role: override.role, reason: override.reason.trim() };
  }

  const emit = (receipt) => {
    if (typeof appendReceipt !== 'function') return;
    try {
      const pending = appendReceipt(receipt);
      if (pending?.catch) pending.catch(() => {});
    } catch {
      // Receipt loss is advisory — the typed advice stands regardless.
    }
  };

  // Local routes never consult — there is no role to suggest and the
  // deterministic fast path needs no shadow annotation.
  if (advice.delegate !== true || typeof advice.role !== 'string') {
    return true;
  }

  // An explicit ask seam is the consult consent; the ambient path only builds
  // a client when the decision plane itself is enabled, so a role-advice-only
  // config never triggers endpoint work.
  const explicitAsk = typeof ask === 'function';
  if (!explicitAsk && resolveDecisionPlaneStage(config) === 'off') {
    return true;
  }

  // Owner-bounded shortlist: the model may only answer inside the
  // deterministic candidate set — a singleton when the owner has one role.
  const candidates = [advice.role];
  const batch = {
    batchId: `role-advice-${now().toString(36)}`,
    boundary: 'role-advice',
    deadlineMs: Math.max(
      500,
      Number.isFinite(config?.decisionPlane?.timeoutMs) ? config.decisionPlane.timeoutMs : 2000,
    ),
    statePacket: {
      stateVersion: 1,
      taskClass: routeSummary?.routingContext?.taskType ?? 'unknown',
      execution: routeSummary?.executionMode ? { mode: routeSummary.executionMode } : {},
      riskSignals: delegationRiskFloorSignals(routeSummary),
    },
    questions: [
      {
        decisionKey: DELEGATION_ADVICE_DECISION_KEY,
        kind: 'choice',
        instruction: 'Pick the delegation role from the owner-bounded shortlist.',
        candidates,
      },
    ],
  };

  let result = null;
  try {
    result = await ask({ batch });
  } catch {
    result = null;
  }
  if (!result) {
    result = { status: 'unavailable', fallbackCode: 'ask-failed', answers: [] };
  }

  // Fold the typed outcome: only a valid in-shortlist answer becomes a
  // suggestion; everything else keeps suggestedRole null with a fallback code.
  const answers = Array.isArray(result.answers) ? result.answers : [];
  let suggestedRole = null;
  for (const answer of answers) {
    if (answer?.decisionKey !== DELEGATION_ADVICE_DECISION_KEY) continue;
    if (answer?.validationStatus !== 'valid') continue;
    const value = typeof answer?.value === 'string' ? answer.value.trim() : null;
    if (value && candidates.includes(value)) {
      suggestedRole = value;
    }
  }
  const outcomeClass = typeof result.status === 'string' ? result.status : 'unavailable';
  advice.model = {
    status: outcomeClass,
    suggestedRole,
    agreement: suggestedRole === null
      ? 'unknown'
      : suggestedRole === advice.role ? 'agree' : 'disagree',
    fallbackCode: result.fallbackCode
      ?? (suggestedRole === null && outcomeClass === 'accepted' ? 'off-shortlist' : null),
  };

  emit({
    kind: outcomeClass === 'unavailable' ? 'fallback' : 'shadow',
    boundary: 'role-advice',
    stage: advice.stage,
    outcomeClass,
    checkpoint: `role-advice batch=${batch.batchId}`,
    latencyClass: result.latencyClass ?? 'unknown',
    decisionKeys: [DELEGATION_ADVICE_DECISION_KEY],
    agreement: advice.model.agreement,
    fallbackCode: advice.model.fallbackCode,
    now: now(),
  });
  return true;
}


const PROMPT_FILE_TOKEN_RE = /[\w@.~+-]+(?:\/[\w@.~+-]+)*\.[A-Za-z][\w]{0,9}\b/g;
const PROMPT_DIR_TOKEN_RE = /[\w@.~+-]+(?:\/[\w@.~+-]+)*\/(?![\w@.~+-])|[\w@.~+-]+(?:\/[\w@.~+-]+)+(?![\w@.~+/-])/g;
function promptNamesFile(promptTokens, filePath, promptDirs = []) {
  const file = String(filePath).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const base = file.split('/').pop();
  if (promptDirs.some((dir) => file.startsWith(`${dir}/`) || file.includes(`/${dir}/`))) return true;
  return promptTokens.some((token) => token === file
    || (token.includes('/') && file.endsWith(`/${token}`))
    || (token.includes('/') && token.endsWith(`/${file}`))
    || token === base);
}
const DOCS_HOUSEKEEPING_PROMPT = /\b(?:docs?|documentation|readme|changelog|worklog|archive|archiving|status\s+(?:file|doc|update)|plans?|commit|tai\s*lieu|tài\s*liệu|luu\s*tru|lưu\s*trữ)\b/i;
const CODE_CHANGE_PROMPT = /\b(?:fix|bug|implement|refactor|rewrite|add\s+(?:a\s+|an\s+|the\s+)?(?:function|feature|option|test|endpoint|handler|support)|patch|crash|error|regression|sua\s+loi|sửa\s+lỗi|them\s+tinh\s+nang|thêm\s+tính\s+năng)\b/i;
export function deriveExpectedSourceProvenance({ promptText = '', targetFile = null, primaryTargets = [], relatedTests = [] } = {}) {
  const valid = (list) => (Array.isArray(list) ? list : []).filter((f) => typeof f === 'string' && f.trim());
  const promptTokens = String(promptText ?? '').replace(/\\/g, '/').toLowerCase()
    .match(PROMPT_FILE_TOKEN_RE)?.map((t) => t.replace(/^\.\//, '')) ?? [];
  const promptDirs = (String(promptText ?? '').replace(/\\/g, '/').toLowerCase().match(PROMPT_DIR_TOKEN_RE) ?? [])
    .map((d) => d.replace(/^\.\//, '').replace(/\/+$/, '')).filter((d) => d && !/\.[a-z][\w]{0,9}$/.test(d));
  const primaries = valid(primaryTargets);
  const tests = valid(relatedTests);
  const target = typeof targetFile === 'string' && targetFile.trim() ? targetFile : null;
  const named = (f) => promptNamesFile(promptTokens, f, promptDirs);
  const anchored = Boolean(target) || [...primaries, ...tests].some(named);
  const advisory = DOCS_HOUSEKEEPING_PROMPT.test(String(promptText ?? '')) && !CODE_CHANGE_PROMPT.test(String(promptText ?? ''));
  const entries = [];
  if (target) entries.push({ file: target, source: 'target' });
  for (const f of primaries) entries.push({ file: f, source: named(f) ? 'prompt' : target ? 'target' : anchored || advisory ? 'index-guess' : 'index-primary' });
  for (const f of tests) entries.push({ file: f, source: !anchored ? (advisory ? 'index-guess' : 'index-primary') : named(f) ? 'prompt' : 'related-test' });
  const seen = new Set();
  const expectedSourceProvenance = entries.filter((e) => (seen.has(e.file) ? false : seen.add(e.file))).slice(0, 8);
  return { expectedSourceFiles: expectedSourceProvenance.map((e) => e.file), expectedSourceProvenance };
}

export function buildRouteSummary({
  activeSkills = [],
  routingContext = {},
  contextRecommendation = null,
  verificationRecommendation = null,
  nextAction = null,
  contextDocs = null,
  routeSchemaStage = 'off',
  runtimeConfig = null,
  resolvedWorkflowPolicy = null,
  // BL-013: precomputed bounded history struct — merged additively via the
  // shared resolver below. Absent/null → no field, byte-identical route.
  historySignals = null,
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
  const { expectedSourceFiles, expectedSourceProvenance } = deriveExpectedSourceProvenance({
    promptText: routingContext.lastExplicitUserPromptText || routingContext.promptText,
    targetFile: routingContext.targetFile,
    primaryTargets: preview.primaryTargets,
    relatedTests: preview.relatedTests,
  });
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
  // v4 M1: one canonical ExecutionPlan (contract + task semantics + planVersion).
  const executionContract = buildExecutionPlan({ executionMode, promptText: routingContext.lastExplicitUserPromptText || routingContext.promptText, targetFile: routingContext.targetFile });
  const continuousExecution = buildContinuousExecutionPolicy(autonomyLevel);
  const tierLane = buildTierLane({ modelTier: executionContract?.modelTier ?? null });
  const completionState = buildCompletionState({
    executionMode,
    executionContract,
    verificationRecommendation,
  });
  const continuationState = buildContinuationState({
    nextActionType: nextAction?.type ?? null,
    completionState,
  });
  // TASK-004 (BL-006): one shared resolver derives the deterministic route
  // fields — the identical object skill-router.sh merges into hook state.
  // The explicit routeSchemaStage param remains authoritative for the resolved
  // groups (callers may force it independent of runtimeConfig); every other
  // stage read comes from runtimeConfig inside deriveRouteFields.
  const routeFields = deriveRouteFields({
    promptText: routingContext.promptText,
    commandText: routingContext.commandText,
    targetFile: routingContext.targetFile ?? null,
    intentMode: routingContext.intentMode ?? null,
    taskType,
    executionMode,
    activeSkillIds: activeSkills.map((entry) => entry.id),
    verificationRecommendation,
    contextPreview: contextRecommendation?.preview ?? null,
    executionScores: routingContext.executionScores ?? {},
    lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText ?? null,
    historySignals,
    config: routeSchemaStage === 'off'
      ? runtimeConfig
      : {
          ...(runtimeConfig && typeof runtimeConfig === 'object' ? runtimeConfig : {}),
          routing: {
            ...(runtimeConfig?.routing && typeof runtimeConfig.routing === 'object'
              ? runtimeConfig.routing
              : {}),
            routeSchema: { stage: routeSchemaStage },
          },
        },
  });
  const riskFloor = routeFields.riskFloor;
  const fastPath = routeFields.fastPath;
  const resolvedRouteFields = routeFields.resolved;
  // C89 TASK-005 (SPEC §6/§11): typed delegation advice shadow — additive,
  // gated on subagentOrchestrator.roleAdvice.stage ('off' → null, route
  // byte-identical). Wraps the deterministic owner verdict; never spawns.
  const delegationAdvice = deriveTypedDelegationAdvice({
    activeSkills,
    routingContext,
    contextRecommendation,
    verificationRecommendation,
    autonomyLevel,
    riskFloor,
    config: runtimeConfig,
  });
  const riskSegment = formatRiskFloorSegment(riskFloor);
  // FR-003 (M01.2' limits fragment): the rigor advisory — emitted whenever
  // rigor.stage is on, independent of fastPath/escalation. Stage off → no
  // segment, byte-identical route.
  const limitsSegment = resolveRouteStage(runtimeConfig, 'rigor') !== 'off'
    ? formatLimitsSegment(deriveCeremonyLimits(executionContract))
    : null;
  const fastPathSegment = formatFastPathSegment(fastPath);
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

  const advisorIntent = classifyAdvisorRequest({
    promptText: routingContext.promptText,
    commandText: routingContext.commandText,
  });
  // Routing-orchestration signals (reference/clone/SQL/reuse/run-all): the
  // same booleans the playbook discriminators read. Purely advisory route
  // metadata — they never set mutation permission by themselves. Conditional
  // spreads keep every other route byte-identical.
  const orchestrationSignals = routingContext.orchestrationSignals ?? null;
  return {
    primaryCommands,
    fallbackCommands,
    preferredOrder,
    policyMode,
    editGuardHint,
    executionMode,
    executionScores,
    executionCandidates,
    // TASK-004 resolver fields — the schema-off contract requires these keys be
    // absent entirely, so they ride the same `resolved` gate (schema stage != off).
    ...(resolvedRouteFields
      ? {
          rigor: routeFields.rigor,
          resumable: routeFields.resumable,
          escalationTriggers: routeFields.escalationTriggers,
          decisionShadow: routeFields.decisionShadowFields,
        }
      : {}),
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
    // BL-013 additive top-level field — present only when the caller supplied
    // a history struct (extraction ran, possibly degraded). Null/absent keeps
    // the route byte-identical for callers without a transcript.
    ...(routeFields.historySignals ? { historySignals: routeFields.historySignals } : {}),
    continuationState,
    autonomyLevel,
    continuousExecution,
    ...(expectedSourceFiles.length > 0 ? { expectedSourceFiles, expectedSourceProvenance } : {}),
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
    // C89 TASK-005 additive field — typed delegation advice shadow; present
    // only when subagentOrchestrator.roleAdvice.stage != 'off' (conditional
    // spread keeps the stage-off route byte-identical).
    ...(delegationAdvice ? { delegationAdvice } : {}),
    // FR-004 additive field — present only when the prompt is an advisor/reference/replan
    // request, so every other route stays byte-identical.
    ...(advisorIntent ? { advisorIntent } : {}),
    // Routing-orchestration signals — present only when detected.
    ...(orchestrationSignals?.referenceTarget ? { referenceTargets: true } : {}),
    ...(orchestrationSignals?.cloneIntent ? { cloneIntent: true } : {}),
    ...(orchestrationSignals?.sqlIntent ? { sqlIntent: true } : {}),
    ...(orchestrationSignals?.reuseFirst ? { reuseFirst: true } : {}),
    ...(orchestrationSignals?.runAll ? { goalScope: 'run-all' } : {}),
    line: line || 'task=unknown',
  };
}

export function buildContinuousExecutionPolicy(autonomyLevel) {
  if (autonomyLevel === 'vibecode') {
    return {
      enabled: true,
      stopOn: ['completion-evidence', 'genuine-blocker', 'dangerous-command-decision'],
    };
  }
  return { enabled: false };
}

export function deriveContextMode(taskType) {
  if (taskType === 'trivial' || taskType === 'simple') return 'LITE';
  if (taskType === 'non-trivial' || taskType === 'shared-simple') return 'FULL';
  return null;
}
export function deriveExecutionScores({
  promptText = '',
  commandText = '',
  targetFile = null,
  intentMode = null,
  taskType = null,
} = {}) {
  const raw = `${promptText ?? ''}\n${commandText ?? ''}`.toLowerCase();
  const sharedRisk = isSharedImpactFile(targetFile);
  // Vietnamese edit verbs (\b never matches around diacritics — JS word chars
  // are ASCII-only), so a small Vietnamese edit like "đổi màu nút thành đỏ"
  // or "sửa cột …" scores as the small mutating task it is instead of
  // falling to the all-zero shared-edit floor.
  const vietnameseEditVerb = /(?<![A-Za-z0-9_])(?:sửa|sua|đổi|doi|thay|chỉnh|chinh|cập\s+nhật|cap\s+nhat)(?![A-Za-z0-9_])/.test(raw.replace(/chuyển\s+đổi|chuyen\s+doi/g, ' '));
  const directTransformSignal = /\b(change|replace|set|rename|convert|swap)\b/.test(raw)
    || hasMechanicalEditCue(raw)
    || /\bchange\s+.+\s+to\s+.+\b/.test(raw)
    // "đổi X thành Y" is the Vietnamese "change X to Y".
    || /(?<![A-Za-z0-9_])(?:đổi|doi|sửa|sua|đặt|dat)\s+[^\n,.;]{1,48}?\s+(?:thành|thanh|to)\s+/.test(raw);
  const smallFixSignal = /\b(adjust|tweak|patch|fix|modify|update|apply)\b/.test(raw) || vietnameseEditVerb;
  const buildSignal = /\b(build|create|add|implement|feature)\b/.test(raw)
    || /(?<![A-Za-z0-9_])(?:thêm|làm\s+thêm|tạo\s+mới|viết\s+thêm|bổ\s+sung|xây\s+dựng)(?![A-Za-z0-9_])/.test(raw);
  const mechanicalEdit = hasMechanicalEditCue(raw);
  const unknownCause = hasUnknownCauseCue(raw);
  // A bare "fix"/"bug"/"lỗi"/"timeout" makes the INTENT debug-specific, but only a diagnostic word or an
  // unknown-cause cue means the cause is unknown; "fix the sort order" names an obvious local defect.
  const diagnosticIntent = intentMode === 'debug-specific'
    && (unknownCause || !targetFile || (taskType === 'non-trivial' && !mechanicalEdit) || /\b(?:debug|triage|crash\w*|stack trace|exception|failing|failed|broken|flaky|investigate|root cause)\b/.test(raw));
  const debugSignal = diagnosticIntent || unknownCause || /\b(root cause|debug|triage|flaky|investigate|why)\b/.test(raw);
  const reviewSignal = intentMode === 'review-specific' || /\b(review|audit|verify|release readiness)\b/.test(raw);
  const failureSignal = !(mechanicalEdit && !unknownCause) && /\b(failing|failed|broken|error|crash|timeout|undefined|exception|eacces|trace)\b/.test(raw.replace(/\b(?:throw|raise|emit|reject|return|log|show|surface)(?:s|es|ing)?\s+(?:an?\s+|the\s+)?(?:[a-z-]+\s+){0,2}[a-z]*(?:error|exception)s?\b/g, ' '));
  const impactSignal = /\b(map impact|impact|blast radius|all affected|across (?:runtime|templates|helpers|adapters|mirrors)|affected adapters|affected mirrors|inspect impact)\b/.test(raw);
  const boundedEditSignal = /\b(one[- ]line|small|tiny|single|local|guard|log line|loading message|label)\b/.test(raw);
  const implementSignal = /\b(implement|apply|update|modify|add|create|ship|deliver|fix)\b/.test(raw)
    || vietnameseEditVerb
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

// --- Greeting fast-path (routing orchestration) --------------------------------
// A prompt that is ONLY a greeting/acknowledgment (≤ ~6 words, no task
// vocabulary, no target file, no command) is a social turn, never work. It
// used to fall through every signal gate with all-zero scores and the
// no-target blastRadius=1 floor minted a shared-edit (mutating) lane + the
// full pipeline (context snapshots, playbook scan, decision shadow). The
// fast path stamps informational, loads no skill, resolves no playbook and
// skips the shadow — deterministically, before any I/O.
// Matched on diacritic-folded tokens so both Vietnamese spellings work.
const GREETING_CORE_TOKENS = new Set([
  'hi', 'hello', 'hey', 'yo', 'chao', 'xin', 'good',
  'morning', 'afternoon', 'evening',
  'thanks', 'thank', 'cam', 'on', 'bye', 'tam', 'biet',
  // Bare acknowledgements ("ok", "có", "được rồi", "yes") are social turns, not work orders:
  // they must never mint a fresh implementation contract (3.4.81 audit).
  'ok', 'okay', 'oke', 'yes', 'yep', 'yeah', 'co', 'duoc', 'vang', 'da', 'u', 'uh', 'um', 'roi', 'dong', 'y',
]);
const GREETING_FILLER_TOKENS = new Set([
  'you', 'u', 'there', 'guys', 'everyone', 'all',
  'ban', 'cac', 'minh', 'moi', 'nguoi', 'nhe', 'nha', 'nhieu',
  'ok', 'okay', 'again', 'still',
]);
function foldRouteText(text = '') {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd');
}
function isPureGreetingPrompt({ promptText = '', commandText = '', targetFile = null } = {}) {
  const raw = String(promptText ?? '').trim();
  if (!raw || String(commandText ?? '').trim() || targetFile) return false;
  if (raw.length > 64) return false;
  const tokens = foldRouteText(raw).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 6) return false;
  let coreHit = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    // Tone-folding makes "đóng" (close) and "đồng" (as in "đồng ý", agreed) the same token:
    // only the pair "dong y" is an acknowledgement; "đóng nhé" is an order to close something.
    if (token === 'dong' && tokens[i + 1] !== 'y') return false;
    if (GREETING_CORE_TOKENS.has(token)) {
      coreHit = true;
    } else if (!GREETING_FILLER_TOKENS.has(token)) {
      return false; // any non-greeting word means this is a task wearing a greeting
    }
  }
  return coreHit;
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
    || /(là\s+(?:[^\s]+\s+){0,2}gì|thế nào|như thế nào|bao nhiêu|khi nào|bao giờ|lúc nào|ở đâu|nghĩa là|được không|không\b)/.test(raw);
  // '?' or a leading/Vietnamese interrogative — required to overrule error wording.
  const strongQuestion = raw.includes('?')
    || /^(what|how|when|which|where|who|is|are|does|do|did|can|could|would|should|will)\b/.test(raw)
    || /(là\s+(?:[^\s]+\s+){0,2}gì|thế nào|như thế nào|bao nhiêu|khi nào|bao giờ|lúc nào|ở đâu)/.test(raw);
  // C85-019: consult-shaped questions overrule subject-matter signal scores.
  // "should I fix X?", "X chưa nhỉ?", "có nên/có cần sửa không?" mention
  // mutation vocabulary as SUBJECT — the ask is a decision/answer, not an
  // order. Tight on purpose: modal-subject inversion restricted to
  // should/shall (decision asks) — "how do I fix…?" and "bạn có thể sửa…
  // giúp tôi không?" are work-shaped questions, not consults.
  const folded = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
  const politeAsk = /\b(?:giup|giuong|ho|dum)\b[^\n?,;]{0,60}\b(?:khong|không)\s*[?!.]?\s*$/.test(folded)
    || /\bcho\b[^\n?,;]{0,60}\b(?:khong|không)\s*[?!.]?\s*$/.test(folded);
  const consultShape = /(?:^|[.!;\n]\s*)(?:should|shall)\s+(?:i|we)\s+(?!(?:i|we)\s)/.test(folded)
    || /\b(?:co|có)\s+(?:nen|can|phai)\s+/.test(folded)
    || /\b(?:chua|duoc khong|dung khong|khong nhi|nhi|roi)\s*[.!?]*\s*$/.test(folded)
    || (!politeAsk && /\b(?:khong|không)\s*[?.!]?\s*$/.test(folded))
    || /\bchi\s+(?:hoi|tu\s+van|giai\s+thich|xem)\b/.test(folded);
    // P1: a consult-shaped clause ("Should I also bump…?", a Vietnamese tail) must never demote a prompt that
    // still carries a real imperative order — otherwise the order loses its completion contract.
    if (consultShape && hasMutationOrder({ promptText, commandText })) return false;
  if (scores) {
    if (!consultShape && (
      scores.implementSignal
      || scores.reviewSignal
      || scores.debugSignal
      || scores.impactSignal
      || scores.smallFixSignal
      || scores.directTransformSignal
    )) {
      return false;
    }
    if (scores.failureSignal && !strongQuestion && !consultShape) {
      return false;
    }
  }
  // C85-019: consult-shape also overrides the vocabulary vetoes — the
  // mutation/debug/lỗi words are the question's SUBJECT, not the ask.
  // chạy/tạo/cài are judged by the shared position rule (ambiguousVerbOrder), not by bare presence.
  const implementWords = /(?<![A-Za-z0-9_])(implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|sửa|thêm|xóa|đổi|thay thế|cập nhật|viết|build)(?![A-Za-z0-9_])/.test(softenEnglishNouns(raw))
    || ambiguousVerbOrder(raw);
  // A leading creative/refinement imperative ("Design a landing page ...", "Improve the workspace ...") is an order even when
  // a modal elsewhere in the prompt ("it should feel premium") looks like a question. Three copies - keep identical.
  if (!strongQuestion && !consultShape && /^(?:please\s+)?(?:design|redesign|improve|restyle|polish|revamp|rework|enhance)\b/.test(raw)) return false;
  if (implementWords && !consultShape) return false;
  const investigationWords = /\b(why|debug|triage|root cause|investigate|tại sao)\b/.test(raw);
  if (investigationWords && !consultShape) return false;
  // \b never matches around 'lỗi' (diacritics are not \w), so test it as a plain
  // substring: an error report is informational only when phrased as a question.
  if (raw.includes('lỗi') && !strongQuestion && !consultShape) return false;
  const reviewWords = /\b(review|audit|verify)\b/.test(raw);
  if (reviewWords && !consultShape) return false;
  // C85-019: consult shape is itself a question signal (Vietnamese tails like
  // "chưa"/"rồi" never match the Latin interrogative regex above).
  return questionSignal || consultShape;
}

// TASK-C85-019: an explicit no-change/advisory assertion overrides the signal
// scores. A report or advisory question carrying fix vocabulary as SUBJECT
// MATTER ("không tạo thay đổi", "giữ nguyên mã", "do not change anything",
// "chỉ tư vấn") still fires implementSignal/smallFixSignal/failureSignal, which
// used to route the turn mutating so the completion gate demanded an Edit the
// user explicitly declined. The override fires only when an assertion phrase is
// present AND no unambiguous implement order survives outside the
// negated/advisory/quoted/report clauses: "sửa file X nhưng giữ nguyên Y"
// keeps its mutation lane because 'sửa file X' is outside the keep-clause,
// while "hook cần được cấu hình để chỉ yêu cầu bằng chứng sửa file" is a
// description of the hook's behavior, not an order. Folded (diacritic-free)
// text is matched so both Vietnamese spellings work. Interrogative-deontic
// forms ("should I…?", "có cần sửa…?") count as advisory requests, not orders;
// a bare "không biết…chưa" uncertainty is NOT an assertion and stays on the
// plain question path.
function hasAdvisoryOnlyAssertion({ promptText = '', commandText = '' } = {}) {
  // A standing owner policy about bugs in general is advisory: no defect is named, nothing to repro.
  if (!String(commandText || '').trim() && isStandingPolicyPrompt(promptText)) return true;
  const folded = `${promptText ?? ''}\n${commandText ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd');
  const trimmed = folded.trim();
  if (!trimmed) return false;
  const advisoryAssertion = /\b(?:do\s+not|don't|dont)\s+(?:change|edit|fix|modify|alter|touch)\b/
    .test(trimmed)
    || /\bno\s+(?:changes?|edits?|updates?|modifications?)\b/.test(trimmed)
    || /\bkeep\s+[^\n.,;]{0,60}\b(?:unchanged|as\s+is|the\s+same|intact)\b/.test(trimmed)
    || /\badvisory\s+only\b/.test(trimmed)
    || /\bonly\s+(?:advis|ask|question|answer|explain|consult|report)/.test(trimmed)
    || /\bjust\s+(?:advis|ask|question|answer|explain|consult|report)/.test(trimmed)
    || /(?:^|[.,;\n]\s*)(?:should|shall)\s+(?:i|we|you)\b/.test(trimmed)
    || /\bgiu\s+nguyen\b/.test(trimmed)
    || /\bmuon\s+giu\b/.test(trimmed)
    || /\bkhong\s+(?:can\s+|muon\s+|phai\s+)?(?:sua|thay\s+doi|tao\s+thay\s+doi|edit|fix|chinh\s+sua|trien\s+khai|cap\s+nhat)\b/
      .test(trimmed)
    || /\bdung\s+(?:sua|thay\s+doi|edit|chinh)\b/.test(trimmed)
    || /\bchi\s+(?:tu\s+van|hoi|giai\s+thich|xem|la\s+cau\s+hoi)\b/.test(trimmed)
    || /\bco\s+(?:can|nen)\s+sua\b/.test(trimmed)
    // C89-008 (user-reported 9-stop loop): a waiting/no-change turn asserts the
    // answer is advisory — "đang chờ kết quả test QAS, không có gì cần sửa" —
    // but matches none of the shapes above and is not question-shaped, so it
    // escaped every informational gate and the stop hook demanded an Edit the
    // honest turn could never produce. 'không có gì' needs its own trigger —
    // the generic 'không (cần) sửa' pattern cannot skip the 'có gì' gap.
    || /\bkhong\s+co\s+gi\s+(?:can|phai|de|dang|con)\s+(?:sua|thay\s+doi|lam|chinh|edit|fix)\b/.test(trimmed)
    || /\bnothing\s+(?:to\s+(?:fix|edit|change|update|modify|do)|needs?\s+(?:fixing|editing|changing|updating))\b/.test(trimmed)
    || /\bdang\s+(?:cho|doi)\b/.test(trimmed)
    || /\b(?:waiting|awaiting)\s+(?:for|on)\b/.test(trimmed)
    || /\bchua\s+(?:can|nen|phai)\s+(?:sua|thay\s+doi|lam|chinh|edit|fix)\b/.test(trimmed)
    || /\b(?:cho|doi)\s+(?:ket\s+qua|bao\s+cao|feedback|phe\s+duyet|duyet|phien\s+ban|ci|test|qas|review|build|deploy|approval|xong)\b/.test(trimmed);
  if (!advisoryAssertion) return false;
  // Strip quoted spans and every clause class that can carry mutation
  // vocabulary without being an order: the advisory/negated assertions
  // themselves, conditional or purpose clauses (nếu/để/cho/if), reported
  // demands of another agent (yêu cầu/ép/bắt/requires/forced), passive
  // necessity descriptions (cần được cấu hình/must be configured), and the
  // ledger's own evidence-class names. Whatever mutation verb remains after
  // the strip is an actual implement order and vetoes the advisory route.
  // C85-019c: clause strips must stop BEFORE a conjunction-joined imperative
  // — "giữ nguyên header và sửa lỗi login" keeps 'và sửa lỗi' as a surviving
  // order; an unbounded [^.,;\n]* swallows it and the order escapes the gate.
  // TAIL = lazy strip ending before 'và'/'and' (folded va|and) or EOS.
  const MUT_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh';
  const TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
  // C89-008: WAIT_TAIL ends a waiting-clause strip before any coordinating
  // conjunction ('và/and/nhưng/rồi/then/later/sau đó') followed by anything up
  // to a mutation verb, or at punctuation/EOS — "đang chờ kết quả nhưng sửa
  // file này" keeps 'sửa file này' as a surviving order.
  const WAIT_TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and|nhung|roi|then|later|sau\\s+do)\\s+[^.,;\\n]*?\\b(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
  const residue = trimmed
    .replace(/"[^"\n]*"|«[^»\n]*»/g, ' ')
      // "tạo plan" / "create a plan": the plan is the deliverable, not a mutation order.
      .replace(/\b(?:tao|lap|viet|create|make|write|draft|produce)\s+(?:cho\s+toi\s+)?(?:a\s+|an\s+|the\s+|1\s+|mot\s+)?(?:one\s+)?(?:structured\s+|forensic\s+|short\s+|brief\s+)?(?:plan|ke\s+hoach|phuong\s+an|lo\s+trinh|roadmap|bao\s+cao|report|danh\s+gia|assessment)\b/g, ' ')
    .replace(/\bwrite-evidence\b|\bverification-evidence\b|\bimpact-evidence\b|\broot-cause\b/g, ' ')
    // P1-A (forensic false block): nouns and investigation questions are not orders. 'write/verification
    // advisory', 'state change', 'each proposed fix' name things; 'whether X may create Y' asks a question to
    // answer. A negated ENUMERATION with objects ('do not implement fixes, modify source code, ... or create
    // commits') negates every item to its sentence end; the older verb-only chain broke at 'fixes'.
    .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
    .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
    .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
    .replace(new RegExp(`\\bwhether\\b[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])|[.,;\\n]|$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])(?:[^.,;\\n\u2014]*?(?:\\s*,\\s*(?:(?:or|and|nor|hay|hoac|va)\\s+)?|\\s+(?:or|nor|hay|hoac)\\s+)(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh|restart|manipulate|resume|push|merge|publish|touch|alter|reset|rollback|revert|commit|kill|release|tag)(?![A-Za-z0-9_]))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
    // A negated LIST ("do not implement, fix, or refactor"; "khong implement, sua, refactor hay chinh") negates every
    // verb in the list: the TAIL strip below stops at the first comma, which would leave the later verbs as orders.
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])(?:\\s*(?:,|,?\\s+(?:or|and|nor|hay|hoac|va))\\s*(?:(?:${MUT_VERBS})(?![A-Za-z0-9_])|(?:${MUT_VERBS})\\s))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
    .replace(new RegExp(`\\bgiu\\s+nguyen\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bmuon\\s+giu\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bkhong\\s+(?!chi\\b)${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bdung\\s+${TAIL}`, 'g'), ' ')
    // C89-008: a waiting clause narrates what the TURN waits on, not what the
    // request orders — verbs inside it ("chờ sửa xong", "waiting for the fix")
    // belong to the wait, not to the implement order.
    .replace(new RegExp(`\\bdang\\s+(?:cho|doi)\\b${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:waiting|awaiting)\\s+(?:for|on)\\b${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:cho|doi)\\s+(?:ket\\s+qua|bao\\s+cao|feedback|phe\\s+duyet|duyet|phien\\s+ban|ci|test|qas|review|build|deploy|approval|xong)\\b${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bnothing\\s+(?:to|needs?)\\b${TAIL}`, 'g'), ' ')
    // 'chưa cần/nên/phải sửa' defers the change — same class as 'không cần
    // sửa' but 'chưa' is not covered by the 'không' strip above. WAIT_TAIL
    // bounds it so '…nhưng sửa phần này' keeps the surviving order.
    .replace(new RegExp(`\\bchua\\s+(?:can|nen|phai)\\s+${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:neu|if)\\s+${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:de|cho)\\s+${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:yeu\\s+cau|doi\\s+hoi|ep\\s+phai|bat\\s+buoc|bat\\s+phai)\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:demand(?:ed|s)?|require(?:d|s)?|forcing|forced|forcibly|must|has\\s+to|have\\s+to)\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?<!\\bvan\\s)(?:can|nen|phai|duoc)\\s+(?:duoc\\s+)?(?:sua|cau\\s+hinh|thay\\s+doi|cap\\s+nhat|edit|fix|config)\\b${TAIL}`, 'g'), ' ')
    .replace(/\bco\s+(?:can|nen)\s+sua\b[^.,;\n?]*/g, ' ')
    .replace(/(?:^|[.,;\n]\s*)(?:should|shall)\s+(?:i|we|you)\b[^.,;\n?]*/g, ' ')
    .replace(/\bchi\s+(?:tu\s+van|hoi|giai\s+thich|xem|la\s+cau\s+hoi|can|la)\b[^.,;\n]*/g, ' ')
    .replace(/\b(?:just|only|simply)\s+(?:advis\w*|asking?|a\s+question|answering?|explaining?|consulting|reporting)\b[^.,;\n]*/g, ' ')
    .replace(/\badvisory\s+only\b[^.,;\n]*/g, ' ')
    .replace(new RegExp(`\\bkeep\\s+[^\\n.,;]{0,60}\\b(?:unchanged|as\\s+is|the\\s+same|intact)\\b${TAIL}`, 'g'), ' ');
  const mutationOrder = /(?<![A-Za-z0-9_])(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![A-Za-z0-9_])/.test(residue);
  return !mutationOrder;
}
// <advisor-intent:begin>
// FR-004: an advisor/reference/replan request hands over a document or roadmap
// and wants a plan back (the advisor-plan route). Deterministic, no I/O.
// Every kind needs plan/document context, so "advisory lock", "hang-advisory",
// a "legal advisor" label or "replan the SQL index" stay null. Three copies
// (taskRouting.js, route-task.mjs, skill-router.sh) — keep them identical.
export function classifyAdvisorRequest({ promptText = '', commandText = '' } = {}) {
  const folded = `${promptText ?? ''}\n${commandText ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .trim();
  if (!folded) return null;
  // A prompt that opens with a bug-fix/edit verb is a code change, not a plan request.
  if (/^(?:please\s+|pls\s+)?(?:fix|debug|rename|remove|delete|refactor|edit|sua\s+loi|xoa|doi\s+ten)(?![a-z0-9_])/.test(folded)) return null;
  const text = folded.replace(/\b(?:legal|financial|tax|investment|academic|career|mortgage)\s+advisors?\b/g, ' ');
  const PLAN = '(?:plans?|planning|ke\\s+hoach|phuong\\s+an|lo\\s+trinh|roadmaps?|blueprints?|specs?)';
  const hasPlan = new RegExp(`\\b${PLAN}\\b`).test(text);
  const hasDoc = /\b(?:tai\s+lieu|documents?|docs?|feedback|gop\s+y)\b|\.md\b/.test(text);
  const replanToken = /\bre-?plan(?:ning|ned)?\b/;
  if ((replanToken.test(text)
      && new RegExp(`\\b(?:advisors?|feedback|gop\\s+y|reference|handoff(?:-create)?|backlog|${PLAN})\\b`).test(text.replace(replanToken, ' ')))
    || /\b(?:lap|len|vach|xay\s+dung)\s+lai\s+(?:ke\s+hoach|plan|phuong\s+an|lo\s+trinh|roadmap)\b/.test(text)
    || /\b(?:revise|rework|redo|rewrite)\s+(?:(?:the|this|my|our|that)\s+)?(?:plan|roadmap)\b/.test(text)) {
    return 'replan';
  }
  // An explicit "plan this task" order stands on its own; the document kinds below
  // are gated so an implementation order that merely mentions a plan, spec, doc or
  // advisor ("implement the plan from the spec") stays null. Plan-making verbs
  // ("create a plan", "handoff-create") are not implementation orders.
  if (/\bplan\s+(?:this|these|the\s+following)\s+(?:task|tasks|work|request|feature)\b/.test(text)
    || /\b(?:lap|len)\s+ke\s+hoach\s+cho\s+(?:(?:task|viec|yeu\s+cau)\s+nay|task|viec|tinh\s+nang|yeu\s+cau|feature)\b/.test(text)) {
    return 'advisor';
  }
  const orderText = text
    .replace(/\bhandoff-create\b/g, ' handoff ')
    .replace(/\b(?:create|build|make|write|draft|produce|generate|tao|viet|soan|lap)\s+(?:(?:a|an|the|me|my|our|one|new|detailed|full|giup|cho|toi|ra)\s+){0,3}(?:plans?|roadmaps?|blueprints?|specs?|ke\s+hoach|phuong\s+an|lo\s+trinh)\b/g, ' ');
  if (hasMutationOrder({ promptText: orderText })) return null;
  if ((/\badvisors?\b/.test(text) && (hasPlan || hasDoc || /\bhandoff-create\b/.test(text)))
    || (/\b(?:tu|co)\s+van\b(?!\s+de\b)/.test(text) && (hasPlan || /\btai\s+lieu\b|\bhandoff-create\b/.test(text)))
    || (/\bhandoff-create\b/.test(text) && (hasPlan || hasDoc))) {
    return 'advisor';
  }
  if (/\breference\s+(?:docs?|documents?|roadmaps?|plans?|specs?|material|brief)\b/.test(text)
    || /\b(?:roadmap|plan|spec|document|doc)\s+(?:as|for)\s+(?:a\s+|the\s+)?reference\b/.test(text)
    || (/\btai\s+lieu\s+tham\s+khao\b/.test(text) && hasPlan)
    || /\b(?:plan|ke\s+hoach)\b[^.\n]{0,40}\b(?:from|based\s+on|according\s+to|theo|dua\s+(?:tren|vao))\s+(?:(?:this|the|a|nay)\s+)?(?:roadmap|spec|brief|document|doc|tai\s+lieu)\b/.test(text)) {
    return 'reference';
  }
  return null;
}
// <advisor-intent:end>

// C85-019: mutation vocabulary ≠ mutation order. The same residue logic the
// advisory gate uses — quotes, negated clauses, conditionals (nếu/để/cho/if),
// reported demands (yêu cầu/ép/requires), necessity phrases (cần được/must be),
// evidence-class names — decides whether ANY surviving verb is an imperative.
// Used by hasAdvisoryOnlyAssertion (assertion + no order → advisory) and by
// the question-shape gate below (question + no order → consult, even when the
// subject vocabulary fires debug/failure/implement signal scores).
// Tone-folding turns unrelated Vietnamese words into mutation verbs: "cái" (this/thing) -> cai (cài),
// "chính" (main/exactly) -> chinh (chỉnh), "Việt" -> viet (viết), "đợi/đời/đối/đội/đôi/đói" -> doi (đổi),
// "cháy/chảy" -> chay (chạy), "sữa" -> sua (sửa), "thèm" -> them (thêm). Mask the toned non-verbs BEFORE
// folding, so "Cái này là gì, tại sao…" is not read as an install order (3.4.81 telemetry audit).
export function maskTonedNonVerbs(text = '') {
  return String(text ?? '').normalize('NFC')
    .replace(/(?<![\p{L}\p{N}_])(?:cái|cải|cãi|chính|việt|cháy|chảy|đợi|đời|đối|đội|đôi|đói|sữa|thèm)(?![\p{L}\p{N}_])/giu, ' _ ');
}
// Position rule for the closed set of verbs that tone-fold onto an order verb but are ordinary
// aspect/nominal words in progress talk: ch\u1ea1y (run / is running), t\u1ea1o (create / the creation of),
// c\u1ea3i/c\u00e0i (improve / install). Input is folded (accent-free, lowercase) text. A verb is an ORDER when it
// has an object or an imperative particle; it is NOT an order after a nominaliser/preposition/copula/
// aspect marker (PREV = cua, viec, su, khi, dang) or when only a stative/degree complement follows
// (co ve + lau, mai, hoai, cham, nhanh, xong, roi, duoc, qua, rat, hoi, ne, then end of clause or a conjunction).
// Imperative particles (di, luon, ngay, giup, gium, ho, nhe) within 3 tokens always keep it an order.
// Non-orders become " _ "; orders are untouched. English: a mutation word right after a determiner/possessive is
// a noun ("the build"), unless a light verb stands before the determiner ("do the build", "finish that update").
// Destructive verbs (x\u00f3a, delete, drop, reset) are deliberately not in this set.
// Three copies (taskRouting.js, route-task.mjs, skill-router.sh) \u2014 keep them identical.
export function softenEnglishNouns(text = '') {
  return String(text).replace(/(?<!\b(?:do|does|doing|perform|finish|complete|handle|start|get|try)\s+)\b(the|a|an|any|this|that|these|those|my|our|your|its|their|his|her)\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|rename|change|write|build|make|install|run|deploy|execute|edit)\b/gi, '$1 _ ');
}
export function softenAmbiguousVerbs(folded = '') {
  const PREV = new Set(['cua', 'viec', 'su', 'khi', 'dang']);
  const PARTICLE = new Set(['di', 'luon', 'ngay', 'giup', 'gium', 'ho', 'nhe']);
  const COMPLEMENT = new Set(['lau', 'mai', 'hoai', 'cham', 'nhanh', 'xong', 'roi', 'duoc', 'qua', 'rat', 'hoi', 'ne']);
  const CONJ = new Set(['ma', 'nhung', 'va', 'thi', 'hay', 'nen', 'khong', 'chua', 'but', 'and', 'so']);
  // Each occurrence is judged on its own (a clause can hold several: "tạo ra Ukit là cải tiến ...").
  // English: a mutation token right after a determiner/possessive is a noun ("the build", "my fix"), never an
  // order. Only that token is softened, so "run the build" / "fix the build" still order through the verb.
  // delete/remove are never softened.
  return softenEnglishNouns(folded).replace(/\b(chay|tao|cai)\b/g, (match, verb, offset, whole) => {
    const prev = whole.slice(0, offset).trimEnd().split(/\s+/).pop() || '';
    const tokens = (whole.slice(offset + match.length).split(/[.,;!?\n]/)[0] || '').split(/\s+/).filter(Boolean);
    if (tokens.slice(0, 3).some((token) => PARTICLE.has(token))) return match;
    if (PREV.has(prev)) return ' _ ';
    let index = 0;
    let consumed = 0;
    while (index < tokens.length) {
      if (tokens[index] === 'co' && tokens[index + 1] === 've') { index += 2; consumed += 1; continue; }
      if (COMPLEMENT.has(tokens[index])) { index += 1; consumed += 1; continue; }
      break;
    }
    if (consumed > 0 && (index >= tokens.length || CONJ.has(tokens[index]))) return ' _ ';
    return match;
  });
}
// The shared predicate: does any ambiguous verb in this text still stand as an order?
export function ambiguousVerbOrder(text = '') {
  const folded = maskTonedNonVerbs(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
  return /\b(?:chay|tao|cai)\b/.test(softenAmbiguousVerbs(folded));
}
function hasMutationOrder({ promptText = '', commandText = '' } = {}) {
  const folded = `${maskTonedNonVerbs(promptText)}\n${commandText ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd');
  const trimmed = softenAmbiguousVerbs(folded.trim());
  if (!trimmed) return false;
  // C85-019c: clause strips must stop BEFORE a conjunction-joined imperative
  // — "giữ nguyên header và sửa lỗi login" keeps 'và sửa lỗi' as a surviving
  // order; an unbounded [^.,;\n]* swallows it and the order escapes the gate.
  // TAIL = lazy strip ending before 'và'/'and' (folded va|and) or EOS.
  const MUT_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh';
  const TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
  // C89-008: WAIT_TAIL ends a waiting-clause strip before a coordinating
  // conjunction ('và/and/nhưng/rồi/then/later/sau đó') followed by anything up
  // to a mutation verb, or at punctuation/EOS.
  const WAIT_TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and|nhung|roi|then|later|sau\\s+do)\\s+[^.,;\\n]*?\\b(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
  const residue = trimmed
    .replace(/"[^"\n]*"|«[^»\n]*»/g, ' ')
      // "tạo plan" / "create a plan": the plan is the deliverable, not a mutation order.
      .replace(/\b(?:tao|lap|viet|create|make|write|draft|produce)\s+(?:cho\s+toi\s+)?(?:a\s+|an\s+|the\s+|1\s+|mot\s+)?(?:one\s+)?(?:structured\s+|forensic\s+|short\s+|brief\s+)?(?:plan|ke\s+hoach|phuong\s+an|lo\s+trinh|roadmap|bao\s+cao|report|danh\s+gia|assessment)\b/g, ' ')
    // Descriptive state, not an order: "đã/vừa [được] + verb" ("hooks vừa được cài đặt") reports
    // something already done. Only the verb is stripped, so a later imperative still survives.
    .replace(/(?<![a-z0-9_])(?:da|vua)\s+(?:duoc\s+)?(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![a-z0-9_])/g, ' ')
    .replace(/\bwrite-evidence\b|\bverification-evidence\b|\bimpact-evidence\b|\broot-cause\b/g, ' ')
    // P1-A (forensic false block): nouns and investigation questions are not orders. 'write/verification
    // advisory', 'state change', 'each proposed fix' name things; 'whether X may create Y' asks a question to
    // answer. A negated ENUMERATION with objects ('do not implement fixes, modify source code, ... or create
    // commits') negates every item to its sentence end; the older verb-only chain broke at 'fixes'.
    .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
    .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
    .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
    .replace(new RegExp(`\\bwhether\\b[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])|[.,;\\n]|$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])(?:[^.,;\\n\u2014]*?(?:\\s*,\\s*(?:(?:or|and|nor|hay|hoac|va)\\s+)?|\\s+(?:or|nor|hay|hoac)\\s+)(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh|restart|manipulate|resume|push|merge|publish|touch|alter|reset|rollback|revert|commit|kill|release|tag)(?![A-Za-z0-9_]))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
    // A negated LIST ("do not implement, fix, or refactor"; "khong implement, sua, refactor hay chinh") negates every
    // verb in the list: the TAIL strip below stops at the first comma, which would leave the later verbs as orders.
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])(?:\\s*(?:,|,?\\s+(?:or|and|nor|hay|hoac|va))\\s*(?:(?:${MUT_VERBS})(?![A-Za-z0-9_])|(?:${MUT_VERBS})\\s))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
    .replace(new RegExp(`\\bgiu\\s+nguyen\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bmuon\\s+giu\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bkhong\\s+(?!chi\\b)${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bdung\\s+${TAIL}`, 'g'), ' ')
    // C89-008: a waiting clause narrates what the TURN waits on, not what the
    // request orders — verbs inside it belong to the wait.
    .replace(new RegExp(`\\bdang\\s+(?:cho|doi)\\b${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:waiting|awaiting)\\s+(?:for|on)\\b${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:cho|doi)\\s+(?:ket\\s+qua|bao\\s+cao|feedback|phe\\s+duyet|duyet|phien\\s+ban|ci|test|qas|review|build|deploy|approval|xong)\\b${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\bnothing\\s+(?:to|needs?)\\b${TAIL}`, 'g'), ' ')
    // 'chưa cần/nên/phải sửa' defers the change — WAIT_TAIL bounds it so a
    // '…nhưng sửa phần này' order survives.
    .replace(new RegExp(`\\bchua\\s+(?:can|nen|phai)\\s+${WAIT_TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:neu|if)\\s+${TAIL}`, 'g'), ' ')
    // 'đối chiếu' (cross-check) folds to 'doi chieu' and is not the verb 'đổi' (change).
.replace(/\bdoi\s+chieu\b/g, ' ')
    // Field telemetry (3.4.81 audit): words that fold onto a mutation verb but name no order.
    // "chưa được cấp quyền cập nhật" / "no permission to update" reports a missing permission (read-only
    // banners); "gì thêm [nữa]" / "thêm nữa không" mean "anything else", never the verb "add".
    .replace(/\b(?:(?:chua|khong)\s+(?:duoc\s+)?(?:cap\s+|co\s+)?quyen|(?:no|not\s+have|without|lacks?)\s+permission\s+to)\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![a-z0-9_])/g, ' ')
    .replace(/(?<=\b(?:con|co)\b[^.?!,;:\n]{0,40})\b(?:gi|nao)\s+them(?:\s+nua)?(?:\s+(?:khong|ko))?\s*(?=[?.!,;:\n]|$)|\bthem\s+nua\s+(?:khong|ko)\s*(?=[?.!\n]|$)/g, ' ')
// R2: a deferred/future clause ("chua sua", "how we would later implement", "R2 onward: ...",
    // "fix strategy ...") describes work for a LATER round, not an order for this turn.
    .replace(new RegExp(`\\bchua\\s+(?:sua|fix|implement|trien\\s+khai|viet|thay\\s+doi)\\b${WAIT_TAIL}`, 'g'), ' ')
    .replace(/\bhow\s+(?:we|i|you|they)\s+(?:would|will|could|should|might)\b[^.,;\n?]*/g, ' ')
    .replace(/\b(?:would|will|could|might)\s+later\b[^.,;\n?]*/g, ' ')
    .replace(/\b(?:r\d+|round\s*\d+)\s+onward\b[^\n]*/g, ' ')
    .replace(/\bfix\s+strategy\b[^\n]*/g, ' ')
    // C85-019b: a "khi <subject> <verb>" when-clause is temporal context —
    // "khi tôi cài hệ thống này" narrates WHEN something happens; the verb
    // inside it is never the order.
    .replace(new RegExp(`\\bkhi\\s+(?:toi|ta|ban|no|anh|chi|he|she|we)\\s+[^.,;\\n?]*?(?=\\s+(?:va|and)\\b|\\s*$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:de|cho)\\s+${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:yeu\\s+cau|doi\\s+hoi|ep\\s+phai|bat\\s+buoc|bat\\s+phai)\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:demand(?:ed|s)?|require(?:d|s)?|forcing|forced|forcibly|must|has\\s+to|have\\s+to)\\b${TAIL}`, 'g'), ' ')
    .replace(new RegExp(`\\b(?<!\\bvan\\s)(?:can|nen|phai|duoc)\\s+(?:duoc\\s+)?(?:sua|cau\\s+hinh|thay\\s+doi|cap\\s+nhat|edit|fix|config)\\b${TAIL}`, 'g'), ' ')
    .replace(/\bco\s+(?:can|nen)\s+sua\b[^.,;\n?]*/g, ' ')
    .replace(/(?:^|[.,;\n]\s*)(?:should|shall)\s+(?:i|we|you)\b[^.,;\n?]*/g, ' ')
    .replace(/\bchi\s+(?:tu\s+van|hoi|giai\s+thich|xem|la\s+cau\s+hoi|can|la)\b[^.,;\n]*/g, ' ')
    .replace(/\b(?:just|only|simply)\s+(?:advis\w*|asking?|a\s+question|answering?|explaining?|consulting|reporting)\b[^.,;\n]*/g, ' ')
    .replace(/\badvisory\s+only\b[^.,;\n]*/g, ' ')
    .replace(new RegExp(`\\bkeep\\s+[^\\n.,;]{0,60}\\b(?:unchanged|as\\s+is|the\\s+same|intact)\\b${TAIL}`, 'g'), ' ')
    // C85-019b: question-tagged mutation verbs are asks, not orders. English:
    // "<modal> I/we <verb>" (should I fix). Vietnamese: S-V-order status
    // questions — "<verb> … (chưa|được không|rồi|nhỉ)?" means "has it been
    // done", never "do it". EXCLUDED: "… giúp/cho/hộ/dùm tôi không?" — the
    // 'không' there is a polite request marker, not a status tag, and the
    // mutation verb is a real order; also EXCLUDED are wh-led modals
    // ("which files should I update") — a selection ask is a plan, not a
    // yes/no consult. These strips run LAST so a real imperative
    // mid-sentence ("sửa file X cho tôi") still survives.
    .replace(/\b(?<!\b(?:which|what|how)\s[^.,;?]{0,30})(?:should|shall)\s+(?:i|we)\s+[^\n?]*[?]?/g, ' ')
    .replace(/[^\n.,;?]{0,80}\b(?:chua|duoc khong|dung khong|khong nhi|nhi|roi|a)\s*[?]?\s*$/g, ' ')
    .replace(/^(?!.*\b(?:giup|giuong|cho|ho|dum)\b)[^\n.,;?]{0,80}\b(?:khong|không)\s*[?]?\s*$/g, ' ')
    .replace(/\b(?:co|có)\s+(?:nen|can|phai)\s+[^\n?]*[?]?/g, ' ');
  return /(?<![A-Za-z0-9_])(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![A-Za-z0-9_])/.test(residue)
      // The canonical engine is the authority on additive/imperative change orders (bo sung, bat buoc them ...)
      // that the residue stripping above treats as obligation prose; the copies must not disagree.
      || ordersAdditiveChange(promptText);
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

  // Analysis-first requests ("what would that touch", "which callers break if …", an upgrade plan to
  // enumerate fallout) ask for an impact map, not an answer and not an edit. They are read-only questions
  // by shape, so this precedes the informational gate; an order to actually edit (hasMutationOrder) wins.
  const impactAnalysisAsk = hasImpactAnalysisCue(`${promptText ?? ''}\n${commandText ?? ''}`)
    && !(hasMutationOrder({ promptText, commandText }) && !/\b(?:plan|list|map|which|what|liet\s+ke|ke\s+hoach|anh\s+huong|kiem\s+tra)\b/.test(foldLaneText(promptText)));
  if (impactAnalysisAsk) {
    return 'map-impact';
  }

  // A release/ship order (bump + publish, cut the release, push the tag, verify before shipping) is
  // review-release unless it is phrased as a how/where question. A bare "push to git" stays delivery-only.
  const releaseOrder = hasReleaseOrderCue(`${promptText ?? ''}\n${commandText ?? ''}`)
    && !/^(?:what|how|which|when|where|who|lam sao|the nao|nhu the nao|vi sao|tai sao|khi nao|bao gio|o dau)\b/.test(foldLaneText(String(promptText || '').trim()))
    && !/\?\s*$/.test(String(promptText || '').trim());
  if (releaseOrder) {
    return 'review-release';
  }

  if (isInformationalPrompt({ promptText, commandText, scores })) {
    return 'informational';
  }

  // TASK-C85-019: an explicit no-change/advisory assertion beats every signal
  // score — the prompt mentions mutation vocabulary as subject matter, not as
  // an order. Checked before the review/delivery/consultation gates so an
  // advisory turn never mints write or verification debt; a surviving
  // imperative outside the negated clause still routes mutating.
  if (hasAdvisoryOnlyAssertion({ promptText, commandText })) {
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
    || /\b(?:la gi|duoc khong)\s*$/.test(foldedPromptText)
    // Field telemetry (3.4.81 audit): a what-is question mid-prompt ("… là gì, …") and a leading
    // explanation request ("giải thích …", "explain …") ask for an answer. Both still pass the
    // hasMutationOrder/targetFile veto below, so "giải thích rồi sửa luôn" stays an order.
    || /\bla gi\s*(?:[,.?!;:\n]|$)/.test(foldedPromptText)
    || /^(?:hay\s+|vui\s+long\s+|lam\s+on\s+|please\s+)?(?:giai\s+thich|explain)\b/.test(foldedPromptText)
    // C85-019: Vietnamese status/consult tails without a '?' — "… chưa",
    // "… chưa nhỉ", "… không nhỉ", "… đúng không", "… à". A question about a
    // defect must not mint the bug-fix floor's write/repro debt (user-reported
    // lock on "Không biết … chưa nhỉ").
    || /\b(?:chua|duoc khong|dung khong|khong nhi|khong|nhi)\s*[.!?]*\s*$/.test(foldedPromptText);
  // Implement verbs (Vietnamese included — the English-only scores above cannot see
  // them) mark an action order even when phrased as a question ("ban sua giup toi…?" is
  // an edit order, not a consultation). A leading interrogative overrides them:
  // "Lam sao ma do duoc khi toi cai…?" asks HOW something is done, it does not order
  // the action performed.
  // C85-019: question shape + no surviving imperative = consult. The
  // pre-C85-019 all-zero-scores clause consulted only when NOTHING in the
  // prompt resembled work — impossible for a question about code. Replacing
  // it with hasMutationOrder keeps "sửa file cho tôi?" (an order wearing a
  // question mark) mutating while "lỗi này chưa nhỉ" / "should I fix the
  // hook?" / "Không biết … đã khắc phục chưa" consult. A targetFile still
  // vetoes: a named artifact is work, not a question.
  const consultationOnlySignal = questionShapedPrompt
    && !hasMutationOrder({ promptText, commandText })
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
    // A small NEW thing (build/add with no fix/edit verb) is a local-build; a bounded tweak stays local-fix.
    return scores.smallFixSignal || scores.directTransformSignal || /\b(?:one[- ]line|guard|log line|loading message|label)\b/.test(raw) ? 'local-fix' : 'local-build';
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

export function buildExecutionModeCandidates({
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

export function applySafeUpwardBias(candidates = [], fallbackMode = 'local-build') {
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


export function buildContinuationState({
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
 * FR-005: `riskEscalation` (level 'high') is the Stop-gate carrier and has two kinds of evidence with
 * different meaning here:
 *  - `stuck-risk` (verified failure evidence): the repeat-count threshold is treated as satisfied
 *    (immediate one-rung escalation) and the effective cap rises to 'smart', overriding the
 *    configured cap. This is a capability escalation, so it also counts as complexity evidence.
 *  - `risk-floor` only (the task touches something dangerous): risk raises verification rigor, not the
 *    model tier. It lifts a Tier 1 chore to the Tier 2 executor at most, so a code lane is never
 *    relabelled smart and the Tier 3 orchestrator is never turned into the implementation worker.
 * The reason is prefixed `stuck-risk:` / `risk-floor:` so consumers can tell the kinds apart from
 * repeat-count escalation. `complexityEvidence` is the only input that may ask for High effort.
 */
export function computeEscalation({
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
  const riskHigh = riskEscalation?.level === 'high';
  const stuckDriven = riskHigh && (riskEscalation.sources ?? []).includes('stuck-risk');
  const floorDriven = riskHigh && !stuckDriven;
  const repeatDriven = Number.isFinite(repeatCount) && repeatCount >= settings.debugLoopThreshold;
  if (!settings.enabled || (!stuckDriven && !floorDriven && !repeatDriven)) {
    return null;
  }
  const currentIndex = settings.tierOrder.indexOf(modelTier);
  if (currentIndex === -1) {
    return null;
  }
  const capIndex = settings.tierOrder.indexOf(settings.cap);
  const smartIndex = settings.tierOrder.indexOf('smart');
  const codeIndex = settings.tierOrder.indexOf('code');
  let effectiveCapIndex = stuckDriven
    ? (smartIndex === -1 ? settings.tierOrder.length - 1 : smartIndex)
    : (capIndex === -1 ? settings.tierOrder.length - 1 : capIndex);
  if (floorDriven && !repeatDriven && codeIndex !== -1) {
    effectiveCapIndex = Math.min(effectiveCapIndex, codeIndex);
  }
  const escalatedIndex = Math.min(currentIndex + 1, effectiveCapIndex);
  if (floorDriven && !repeatDriven && escalatedIndex <= currentIndex) {
    return null;
  }
  const escalatedTier = settings.tierOrder[escalatedIndex];

  return {
    escalatedTier,
    complexityEvidence: stuckDriven || repeatDriven,
    escalationReason: stuckDriven || floorDriven
      ? `${stuckDriven ? 'stuck-risk' : 'risk-floor'}: level=${riskEscalation.level} sources=${(riskEscalation.sources ?? []).join(',')} file=${targetFile ?? 'null'}`
      : `repeat-count=${repeatCount} threshold=${settings.debugLoopThreshold} file=${targetFile ?? 'null'}`,
  };
}

/** Attaches escalatedTier/escalationReason to routeSummary, additive alongside modelTier. */
export function applyEscalationToRouteSummary(routeSummary = null, { config = null, targetFile = null, rootDir = null, sessionId = null } = {}) {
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
  const mainTier = resolveMainTier({ rootDir, config, sessionId: sessionId ?? null });
  routeSummary.tierLane = buildTierLane({
    modelTier: routeSummary.executionContract?.modelTier ?? null,
    escalatedTier: escalation?.escalatedTier ?? null,
    mainTier: mainTier.tier,
    mainTierSource: mainTier.source,
    delegationPolicy: routeSummary.executionContract?.delegationPolicy ?? null,
    executionMode: routeSummary.executionMode ?? null,
    complexityHigh: escalation?.complexityEvidence === true,
    riskHigh: routeSummary.riskFloor?.floor === 'high-risk',
    playbookId: routeSummary.playbookId ?? null,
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
  // Exact-copy / environment-parity asks ("y chang QAS", "giống hệt", identical, QAS→PRD) must
  // miss nothing: route them non-trivial so the project docs/code map load before the inventory.
  if (/(?<![a-z0-9_])(?:y (?:chang|het|hệt)|giống hệt|giong het)(?![a-z0-9_])|\b(?:identical|exact) (?:copy|replica|clone) of\b|\b(?:schema|data|env(?:ironment)?) parity\b|\b(?:qas|uat|staging|sit)\s*(?:->|→|sang|to|qua)\s*(?:prd|prod|production)\b/.test(lower)
    && (!/\?\s*$|^\s*(?:why|what|how|when|where|which|is|are|does|do|did|can|tại sao|vì sao|sao)(?![\p{L}\p{N}_])/u.test(lower)
      || /(?<![\p{L}\p{N}_])(?:create|make|copy|clone|build|migrate|deploy|sync|generate|add|tạo|làm|chuyển|đồng bộ|nhân bản|sao chép)(?![\p{L}\p{N}_])/u.test(lower))) {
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


export function isTestLikeFile(filePath) {
  return /\.(test|spec)\.[a-z0-9]+$/i.test(filePath)
    || /(^|\/)(?:__tests__|tests?|specs?)\//i.test(filePath);
}

export function summarizeCompactList(values, limit = 2) {
  const normalized = unique(values);
  return {
    items: normalized.slice(0, limit),
    total: normalized.length,
  };
}

export function countDelegationContextBreadth(preview = {}) {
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

export function stripShellQuotes(value) {
  return String(value ?? '').replace(/^['"]|['"]$/g, '');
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
  // V5-16: Cargo policy files change the derived cargo commands (--locked,
  // cargo +<channel>), so they key the cached plan too.
  trackedFiles.push('Cargo.toml', 'Cargo.lock', 'rust-toolchain', 'rust-toolchain.toml');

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

  // V5-16: nested crate manifests/locks/toolchains shape the cargo plan (walked only for a Rust root).
  if (entries.some((e) => e.filePath === 'Cargo.toml' && e.mtimeMs !== null)) {
    entries.push(...await nestedCargoFingerprintEntries(rootDir));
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

export async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

const DELEGATABLE_IMPLEMENTATION_SKILL_IDS = new Set([
  'delivery',
  'frontend',
  'uiux',
  'frontend-vue',
  'backend-api',
  'postgres',
  'sql-optimization-patterns',
]);

function getRootDir(argv) {
  const value = readFlagValue(argv, '--root');
  return value ? path.resolve(value) : process.cwd();
}

// A valued flag never swallows a following known flag (`--adapter --vision` leaves --vision a flag).
const ROUTE_TASK_KNOWN_FLAGS = new Set(['--root', '--target', '--target-file', '--type', '--tool-command', '--last-prompt', '--session-id', '--task-instance-id', '--adapter', '--transcript', '--vision', '--decision-shadow']);

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1] && !ROUTE_TASK_KNOWN_FLAGS.has(argv[exact + 1])) return argv[exact + 1];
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
    return Boolean(prev && ['--root', '--target', '--type', '--tool-command', '--last-prompt', '--session-id', '--task-instance-id', '--adapter', '--transcript'].includes(prev));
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

// G22: the owner's autonomy level steers the verification execution policy (conservative keeps the
// confirm-first ask), so the CLI/Codex route reads it from the merged config like the Claude hook does.
function resolveAutonomyLevel(config) {
  return String(config?.autonomy?.level || 'balanced').trim();
}

function buildVerifyContextRequestKey({
  indexGeneratedAtMs = null,
  projectFingerprint = '',
  intent = '',
  targetFile = null,
  taskType = null,
  autonomyLevel = 'balanced',
} = {}) {
  return buildCompactMachineKey('verify-v1', {
    indexGeneratedAtMs,
    projectFingerprint,
    intent: String(intent || '').trim(),
    targetFile: String(targetFile || '').trim(),
    taskType: String(taskType || '').trim(),
    // Same key shape as verify-context.mjs: a cached plan never bleeds across autonomy levels.
    autonomyLevel: String(autonomyLevel || 'balanced').trim(),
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
  autonomyLevel = 'balanced',
  playbookTiers = null,
} = {}) {
  return buildCompactMachineKey('route-v3', {
    commandNamespace,
    playbookTiers,
    // G22: the execution policy depends on the owner's autonomy level — never replay a route cached under another level.
    autonomyLevel: String(autonomyLevel || 'balanced').trim(),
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
    completionRule: routeSummary?.executionContract?.completionRule ?? null,
    preferredOrder: unique(routeSummary?.preferredOrder ?? []),
    // Fingerprint payload ends here — everything below was REMOVED (C85 fix
    // round): continuation/next-action/helper/command fields derive from the
    // LIVE session (prior context, ledger state, previousRouteSummary), so the
    // same re-asked prompt fingerprinted differently every emission. An
    // unstable routefp-v3 breaks every downstream join keyed on it —
    // historySignals.fixLoopCount (BL-013), ledger routeFingerprint joins
    // (BL-003/004), feedbackEvents re-route joins (BL-018), and the escalation
    // same-loop key itself. The fingerprint is a "same-symptom" join key, not
    // a dedupe key — stable request features only.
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
  taskInstanceId = `task-${crypto.randomBytes(16).toString('hex')}`,
}) {
  const helpers = compactHelpers({
    verificationRecommendation: route.verificationRecommendation ?? null,
    routeSummary: route.routeSummary ?? null,
  });

  return {
    ...(sessionId ? { sessionId } : {}),
    requestKey,
    taskInstanceId,
    ...(route.routeSummary?.executionContract ? {
      contractOrigin: 'classified',
      semanticIdentity: semanticContractIdentity({
        promptText: route.routingContext?.lastExplicitUserPromptText || '',
        targetFile: route.routingContext?.targetFile || '', taskInstanceId,
      }),
    } : {}),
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

// Route memory written by an older UKit may name a retired skill; map it to its tombstone replacement.
function normalizeRetiredSkillState(state) {
  return state && typeof state === 'object' && Array.isArray(state.activeSkills)
    ? { ...state, activeSkills: normalizeSkillList(state.activeSkills) }
    : state;
}

function compactActiveSkills(activeSkills = []) {
  return normalizeSkillList(activeSkills).map((item) => ({
    id: item.id,
  }));
}

function compactRoutingContext(routingContext = {}) {
  return {
    adapter: routingContext.adapter ?? 'claude',
    lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText ?? '',
    targetFile: routingContext.targetFile ?? null,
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
      ...(Array.isArray(routeSummary.expectedSourceProvenance) ? { expectedSourceProvenance: routeSummary.expectedSourceProvenance } : {}),
    } : {}),
    nextActionType: routeSummary.nextActionType ?? null,
    nextActionCommand: routeSummary.nextActionCommand ?? null,
    helperHint: routeSummary.helperHint ?? null,
    // TASK-004 (BL-006) shared-resolver fields — identical to what
    // skill-router.sh persists (identical block documented there) and to what
    // route-task.mjs / taskRouting.js routeSummary emits on the helper path.
    // C92-A-01: riskFloor is the safety-critical one — without it a rescued
    // high-risk route re-runs fix-loop escalation at 'runnable' depth with
    // riskSignals: [] (fail-open on the verification gate). Unconditional
    // null/[] defaults keep the persisted shape identical to the hook writer.
    rigor: routeSummary.rigor ?? null,
    fastPath: routeSummary.fastPath ?? null,
    riskFloor: routeSummary.riskFloor ?? null,
    resumable: routeSummary.resumable ?? null,
    decisionShadow: routeSummary.decisionShadow ?? null,
    escalationTriggers: Array.isArray(routeSummary.escalationTriggers)
      ? routeSummary.escalationTriggers
      : [],
    // TASK-007 (BL-009): playbook fields survive compaction so
    // skill-router-state.json and cached route states carry the identical
    // playbookId/workGroup the helper emitted. BL-010 adds the direct/handoff
    // path + the ARCH fast-path enum — the guard + eval fixtures read them
    // off persisted route state.
    playbookId: routeSummary.playbookId ?? null,
    workGroup: routeSummary.workGroup ?? null,
    path: routeSummary.path ?? null,
    fastPathKind: routeSummary.fastPathKind ?? null,
    ...(routeSummary.playbookReason ? { playbookReason: routeSummary.playbookReason } : {}),
    ...(routeSummary.playbookLoad ? { playbookLoad: routeSummary.playbookLoad } : {}),
    // Playbook delivery: file/candidates survive compaction (the body is read
    // at print time and never persisted; conditional — absent keys keep
    // unrouted states byte-identical).
    ...(routeSummary.playbookFile ? { playbookFile: routeSummary.playbookFile } : {}),
    ...(Array.isArray(routeSummary.playbookCandidates) && routeSummary.playbookCandidates.length ? { playbookCandidates: routeSummary.playbookCandidates } : {}),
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
    // BL-019: the applied measured tier survives compaction — additive so
    // stage-off/no-map routes keep the pre-BL-019 compact shape.
    ...(routeSummary.measuredTier != null ? { measuredTier: routeSummary.measuredTier } : {}),
    // BL-018 (SPEC FR-006): the fix-loop escalation fields survive compaction
    // so persisted route state carries the deeper lane — the next emission's
    // exhaustion check and the stop gate read them off this record.
    // escalatedRouteFingerprint is the same-loop join key: the prior record
    // only binds when its stamped fingerprint equals the next emission's.
    ...(routeSummary.escalatedLane ? {
      escalatedLane: routeSummary.escalatedLane,
      escalateReason: routeSummary.escalateReason ?? null,
      ...(routeSummary.escalatedRouteFingerprint != null ? {
        escalatedRouteFingerprint: routeSummary.escalatedRouteFingerprint,
      } : {}),
      ...(routeSummary.escalatedVerificationDepth != null ? {
        escalatedVerificationDepth: routeSummary.escalatedVerificationDepth,
      } : {}),
      // The escalation is a lease (attempts + TTL); without it on disk a reader cannot tell a live
      // escalation from a spent one (the dispatch hook and the next emission's preserve both need it).
      ...(routeSummary.escalationLease && typeof routeSummary.escalationLease === 'object' ? {
        escalationLease: routeSummary.escalationLease,
      } : {}),
    } : {}),
    // FR-005: riskEscalation is the Stop-gate carrier (FR-006) — it must survive
    // skill-router-state.json compaction. Conditional spread keeps stage-off
    // output byte-identical (no key emitted when the field is absent).
    ...(routeSummary.riskEscalation ? { riskEscalation: routeSummary.riskEscalation } : {}),
    // M07 (TASK-005): the decision-plane shadow receipt survives compaction so
    // persisted route state keeps the redacted outcome. Conditional spread —
    // stage-off output stays byte-identical (no key emitted when absent).
    ...(routeSummary.decisionPlane ? { decisionPlane: routeSummary.decisionPlane } : {}),
    ...(routeSummary.advisorIntent ? { advisorIntent: routeSummary.advisorIntent } : {}),
    // Routing-orchestration signals survive compaction so persisted route
    // state carries the same reference/clone/SQL/reuse/run-all metadata the
    // helper emitted. Conditional spreads — absent keeps output identical.
    ...(routeSummary.referenceTargets ? { referenceTargets: true } : {}),
    ...(routeSummary.cloneIntent ? { cloneIntent: true } : {}),
    ...(routeSummary.sqlIntent ? { sqlIntent: true } : {}),
    ...(routeSummary.reuseFirst ? { reuseFirst: true } : {}),
    ...(routeSummary.goalScope ? { goalScope: routeSummary.goalScope } : {}),
    // C89 TASK-005: the typed delegation advice survives compaction so
    // persisted route state keeps the shadow verdict. Conditional spread —
    // stage-off output stays byte-identical (no key emitted when absent).
    ...(routeSummary.delegationAdvice ? { delegationAdvice: routeSummary.delegationAdvice } : {}),
    // BL-013: bounded history counters survive compaction so persisted route
    // state + cached routes keep the identical struct. Conditional spread —
    // absent keeps output byte-identical.
    ...(routeSummary.historySignals ? { historySignals: routeSummary.historySignals } : {}),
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

  // Greeting fast-path: a social turn needs no memory recall.
  if (routingContext?.greetingFastPath) {
    return false;
  }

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

// Orchestration telemetry for the audit row: what the route REQUESTED (tier lane / effort) next to
// what the host evidences. Effective values are never inferred from an alias — the only host
// evidence available to a hook child is the CLAUDE_EFFORT env; the model stays UNKNOWN.
// skill-router.sh builds the same object (audit row parity).
export function buildOrchestrationAudit(routeSummary = null, env = process.env) {
  const lane = routeSummary?.tierLane;
  if (!lane || typeof lane !== 'object') {
    return null;
  }
  return {
    mainTier: lane.mainTier ?? null,
    mainTierSource: lane.mainTierSource ?? null,
    requestedTier: lane.tier ?? null,
    lane: lane.instruction ? (lane.mainTier === 'smart' ? 'dispatch-worker' : 'handoff') : 'inline',
    requestedEffort: lane.effort ?? null,
    effortBinding: lane.effortBinding ?? null,
    effectiveEffort: env?.CLAUDE_EFFORT || 'UNKNOWN',
    // v4 M2: observed from the host transcript (last served assistant model), else UNKNOWN.
    effectiveModel: routeSummary?.historySignals?.observedModel || 'UNKNOWN',
  };
}

function buildRouteAuditEntry({ route = null, state = null } = {}) {
  const routingContext = route?.routingContext ?? state?.routingContext ?? {};
  const routeSummary = route?.routeSummary ?? state?.routeSummary ?? {};
  const candidateModes = Array.isArray(routeSummary?.approachSelector?.candidateModes)
    ? routeSummary.approachSelector.candidateModes
    : [];

  return {
    ts: Date.now(),
    // TASK-007 (BL-009): playbook route fields — join key for the playbook
    // spine (BL-010/011/012 read playbookId off the route row). BL-010 adds
    // the direct/handoff path + fast-path enum so the eval join can assert
    // `direct, fastPath=small-feature` (E-01).
    playbookId: routeSummary.playbookId ?? null,
    workGroup: routeSummary.workGroup ?? null,
    playbookLoad: routeSummary.playbookLoad ?? null,
    playbookReason: routeSummary.playbookReason ?? null,
    playbookCandidates: Array.isArray(routeSummary.playbookCandidates) ? routeSummary.playbookCandidates.slice(0, 8) : null,
    path: routeSummary.path ?? null,
    fastPathKind: routeSummary.fastPathKind ?? null,
    source: state?.source ?? 'task-route',
    requestKey: state?.requestKey ?? null,
    // Continuation-identity audit join: which task this row served and where its
    // id/contract came from (gate continuation vs fresh route). Telemetry only —
    // deliberately excluded from dedupeKey/fingerprint inputs.
    taskInstanceId: state?.taskInstanceId ?? null,
    taskIdOrigin: state?.taskIdOrigin ?? null,
    taskKind: routeSummary?.executionContract?.taskKind ?? null,
    planVersion: routeSummary?.executionContract?.planVersion ?? null,
    contractOrigin: state?.contractOrigin ?? null,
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
    // BL-019: the effective tier the route ran under — the join buckets
    // per-(mode,tier) reliability off this column. Telemetry only.
    modelTier: routeSummary?.executionContract?.modelTier ?? null,
    measuredTier: routeSummary?.measuredTier ?? null,
    competingMode: routeSummary?.approachSelector?.competingMode ?? null,
    competingScoreGap: routeSummary?.approachSelector?.competingScoreGap ?? null,
    candidateModes: candidateModes.slice(0, 3),
    nextActionType: routeSummary.nextActionType ?? null,
    nextMilestone: routeSummary?.continuationState?.nextMilestone ?? null,
    repeatCount: routeSummary?.continuationState?.repeatCount ?? null,
    rescueMode: routeSummary?.continuationState?.rescueMode ?? null,
    wideningBlocked: routeSummary?.continuationState?.wideningBlocked ?? null,
    // BL-018: the deeper lane the fix-loop escalation chose (or 'blocked') —
    // the re-route feedback join keys on routeFingerprint, so a lane change
    // like this one is exactly the event that collector was built to see.
    escalatedLane: routeSummary?.escalatedLane ?? null,
    escalateReason: routeSummary?.escalateReason ?? null,
    // BL-013: bounded history counters on the audit row — same struct as the
    // route record, identical to the hook's audit emission.
    historySignals: routeSummary?.historySignals ?? null,
    orchestration: buildOrchestrationAudit(routeSummary),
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
export async function persistSharedRouteState(filePath, state, { expectedRouteBytes } = {}) {
  const owner = normalizeSessionId(state?.sessionId);
  const root = path.resolve(path.dirname(filePath), '..', '..');
  const safe = owner?.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  const sidecar = owner && path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${safe}.json`);
  if (sidecar && expectedRouteBytes === undefined) return { ok: false, reason: 'missing-expected-version', waitedMs: 0 };
  const write = async () => {
    let current = null;
    if (sidecar) {
      try { current = await fs.readFile(sidecar, 'utf8'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (current !== expectedRouteBytes) return { ok: false, reason: 'stale', waitedMs: 0 };
    }
    // This is a persistence revision, not handoff ownership or generation.
    // Stamp every publication so an A → B → A route cannot recreate its old bytes.
    const published = sidecar ? { ...state, routePersistenceRevision: crypto.randomUUID() } : state;
    // The pending marker is the only record of this session while the publication is in flight, so it must carry
    // the owner STOP. A standing STOP on the committed sidecar survives an interrupted publication unless the new
    // publication itself carries a control. Fail-closed: a stranded marker keeps the STOP, never drops it.
    const committedControl = (() => {
      try {
        const committed = current === null ? null : JSON.parse(current);
        return committed?.ownerControl?.kind === 'stop' && committed.sessionId === owner ? committed.ownerControl : null;
      } catch { return null; }
    })();
    const markerControl = state.ownerControl ?? committedControl;
    if (sidecar) await writeJsonAtomic(sidecar, { sessionId: owner, taskInstanceId: state.taskInstanceId, routeGeneration: state.routeGeneration, routePersistenceRevision: published.routePersistenceRevision, routePublicationIncomplete: true, ...(markerControl ? { ownerControl: markerControl } : {}) });
    // The sidecar lock is held, so no other route writer can publish meanwhile. When the shared write
    // did not happen (lock busy/failed) and the shared slot is provably unchanged, restore the previous
    // committed sidecar instead of stranding a pending marker over a still-valid route.
    const readBytes = async (file) => { try { return await fs.readFile(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
    const priorShared = sidecar ? await readBytes(filePath) : null;
    const rollback = async () => {
      if (!sidecar) return;
      try {
        if (await readBytes(filePath) !== priorShared) return;
        if (current === null) await fs.rm(sidecar, { force: true });
        else {
          // Byte-exact: other writers compare the sidecar by its exact bytes.
          const tempPath = `${sidecar}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
          try { await fs.writeFile(tempPath, current, 'utf8'); await fs.rename(tempPath, sidecar); }
          catch (error) { await fs.rm(tempPath, { force: true }).catch(() => {}); throw error; }
        }
      } catch { /* the pending marker stays: readers fail closed */ }
    };
    let result;
    try { result = await withAsyncLock(filePath, {}, () => writeJsonAtomic(filePath, published)); }
    catch (error) { await rollback(); throw error; }
    if (!result.ok) { await rollback(); return result; }
    if (sidecar) await writeJsonAtomic(sidecar, published);
    return result;
  };
  const locked = sidecar ? await withAsyncLock(sidecar, {}, write) : { ok: true, value: await write() };
  const result = locked.ok ? locked.value : locked;
  if (!result.ok) console.error(`route-task: route lock ${result.reason} after ${result.waitedMs}ms — state write skipped (fail-closed)`);
  return result;
}

async function requirePersistedRouteState(filePath, state, options) {
  const result = await persistSharedRouteState(filePath, state, options);
  if (!result.ok) throw new Error(`route state not persisted: ${result.reason}`);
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
    rotateAppendLogSync(routeAuditSegmentsPath(filePath));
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
    rotateAppendLogSync(routeAuditSegmentsPath(filePath));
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
  // v4 M2 S2: worker/handoff lane requests also land in the bounded dispatch record.
  await recordDispatchFromAudit(filePath, entry);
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

// The project summary replaces a record only when it really says the same thing. Approved rules are kept
// in fields the summary does not show, so hiding every record of the project lost them all.
const plainWords = (text) => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function hasLegacyTwin(item, legacyById) {
  const legacy = legacyById.get(recordLegacyKey(item));
  if (!legacy) return false;
  if (legacy.type !== 'project') return true;
  const shown = plainWords(buildMemorySegments(legacy).map((segment) => segment.text ?? '').join(' '));
  return ` ${shown} `.includes(` ${plainWords(item.record.text)} `);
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
  const items = await redactRecallDocs(
    await listMemoryItems(rootDir, { config: memoryConfig, projectId: binding.projectId }), memoryConfig,
  );
  // v2/legacy dedup: collect the legacy-lane ids first, then drop any record
  // whose logical twin (meta.legacyId → session:<id>, project_id →
  // project:<id>) is present — the legacy item carries the richer summary.
  const legacyById = new Map(
    items.filter((item) => item.type !== 'record').map((item) => [item.id, item]),
  );
  const eligibleCtx = { projectId: binding.projectId, projectAliases: binding.aliases, includeUser: false };
  const eligibleItems = items
    .filter((item) => item.type !== 'user')
    .filter((item) => {
      if (item.type === 'record') {
        // Policy-owned eligibility (M01-05): repo-bound records require
        // project_id === resolved id; null project_id denied by default.
        if (!memoryRecordEligible(item.record, eligibleCtx).ok) return false;
        return !hasLegacyTwin(item, legacyById);
      }
      if (item.type === 'project' || item.type === 'session') {
        return matchesProjectBinding(item, binding);
      }
      return true;
    });
  // Score-before-cut (3.5.1): every eligible item plus the markdown source
  // bullets goes through the shared BM25 engine; only then is the top 2 cut.
  const itemById = new Map();
  const docs = eligibleItems.map((item) => {
    itemById.set(item.id, item);
    return {
      id: item.id,
      type: item.type === 'record' ? item.record.type : item.type,
      provenance: item.type === 'record' ? item.record.provenance : undefined,
      // Records go in as their raw text, exactly as the CLI lane passes them: a
      // type prefix would defeat the engine's start-anchored episode shape checks.
      text: item.type === 'record'
        ? String(item.record.text ?? '')
        : buildMemorySegments(item).map((segment) => String(segment.text ?? '')).join(' '),
      created_at: getMemoryTimestamp(item),
    };
  });
  const recalled = await recallForHook({
    projectRoot: rootDir, query: taskQuery, docs, config: memoryConfig, limit: 2,
    annotate: (pool) => withValidity(rootDir, pool),
  });
  const validityById = new Map(recalled.ranked.map((entry) => [entry.doc.id, entry.doc]));
  const rankedItems = recalled.ranked.map((entry) => (entry.doc.type === 'markdown'
    ? { id: entry.doc.id, type: 'markdown', doc: entry.doc }
    : itemById.get(entry.doc.id))).filter(Boolean);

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

  const line = rankedItems.map((item) => (item.type === 'markdown'
    ? renderMarkdownDoc(item.doc, 120)
    : `${buildPreviousContextSnippet(item, freshnessById.get(item.id))}${staleSuffix(validityById.get(item.id))}`)).join(' | ');
  return {
    line,
    selectedIds: rankedItems.map((item) => item.id),
    // The rendered line is part of the key: a corrected note keeps its id (file:line) and has no
    // timestamp, so without it a repeated prompt would reuse the route that carries the old text.
    fingerprint: buildCompactMachineKey('route-memory-v2', {
      line,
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
