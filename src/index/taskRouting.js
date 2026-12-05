import { classifyTaskSemantics, applyTaskSemantics } from '../core/executionContracts.js';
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
} from '../core/executionContracts.js';
import { resolveModelRoles, readMergedRuntimeConfig, resolveConfigStage, resolveSubagentOrchestratorStage } from '../core/runtimeConfig.js';
import { runShadowDecisions } from '../decision/shadow.js';
import { resolvePlaybook } from '../core/userPlaybooks.js';
import { resolvePlaybookRoute, loadRegistry } from './playbookRegistry.js';
import { extractHistorySignalsAsync } from './sessionHistoryExtractor.js';
import { applyMeasuredTier } from './tierSelection.js';
import { createDecisionClient } from '../decision/client.js';
import {
  applyFixLoopEscalation,
  isFixLoopEscalationDue,
} from './fixLoopEscalation.js';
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
  resolveRouteSchemaStage,
  resolveRouteStage,
  deriveRiskFloor,
  formatRiskFloorSegment,
  deriveCeremonyLimits,
  formatLimitsSegment,
  deriveFastPath,
  formatFastPathSegment,
  isDeliveryOnlyRequest,
  buildCompletionState,
  validateResolvedRoute,
  compactResolvedRoute,
  deriveRouteFields,
  resolveDecisionPlaneStage,
} from './routeResolver.js';

// TASK-004 (BL-006): the derivation primitives this file used to carry inline
// now live in routeResolver.js — the canonical half of the shared resolver the
// hook path consumes via route-resolver.mjs. Exported names stay identical via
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
  resolveRouteSchemaStage,
  resolveRouteStage,
  deriveRiskFloor,
  formatRiskFloorSegment,
  deriveCeremonyLimits,
  formatLimitsSegment,
  deriveFastPath,
  formatFastPathSegment,
  buildCompletionState,
  validateResolvedRoute,
  compactResolvedRoute,
  deriveRouteFields,
};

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
5. Keep the rejected hypotheses — one line each, why ruled out. When rejections on
   this same defect cross the fix-loop threshold, stop retrying this lane —
   escalate to runtime-forensics (live symptom) or a deeper debug/verify lane.
Tests: the regression test joins a focused file with budget left (or a new
one), reuses its fixtures, and tears down anything it builds.
Reply: what was broken, root cause, fix, how verified — paste failing-then-passing
repro output verbatim.
Ask the human only for: irreversible writes, a genuine preference call no experiment settles, or a real dead end. Everything else: do it, report it.`,
  'feature-implementation': `You own this task. Normalize the goal, build, verify.
If the user says "new task", re-route — do not treat the message as the next step.
1. State the done condition as a checkable predicate before writing code.
2. Find the established analog — follow it unless you name why it does not fit.
   (Skippable only when you can name why no analog exists.)
3. Name the data shape and its organizing structure before writing logic.
4. Implement the smallest change satisfying the predicate.
5. Verify against the predicate on the real artifact — not "it compiles".
6. Widen once: check the impact surface the route named, no broader.
Reference reuse: when the ask points at an existing surface ("like the Customer
page", "giống trang X", "same as module Y"), read that surface first and mirror
its structure — the reference defines the done predicate, not just inspiration.
Reuse-first: when the ask names an existing function, helper, or pattern
("using validation from Z", "dùng hàm có sẵn"), reuse it — extend or wrap
before writing new logic, and name the reuse in the report.
Clone: when the ask duplicates a feature ("clone the Customer page", "nhân bản
tính năng X"), copy the source feature's structure, rename and adapt each
surface, and verify the clone against the same predicate class as the original.
Tests: plan the layout before writing them — category, expected case count
(parametrize expanded), focused files within the per-file budget, fixture scope
and teardown, data isolated before app import (testing-quality). Meaningful
coverage, never one giant file; full suite only via test-batches.mjs run.
Reply: what changed, the predicate, the evidence it now holds.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.`,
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
  // BL-013: optional transcript pointer + caller-known route keys for the
  // bounded history extractor. Absent → historySignals degrades (zeroed struct
  // with degraded:true), never throws, ≤50ms tail read.
  transcriptPath = null,
  // BL-018: prior emission for the same route — the fix-loop escalation's
  // exhaustion check reads its escalatedLane. Absent → first emission.
  previousRouteSummary = null,
  // BL-018: injected seams for the lane-deepening decision + registry check
  // ({ask, appendReceipt, runtimeForensicsPresent}); absent → real client +
  // real registry. decisions.tsv rows are a caller concern on this surface.
  escalationDecision = null,
  // C89 TASK-005 (SPEC §6): injected seams for the typed delegation-advice
  // consult ({ask, appendReceipt, override}); absent → real decision client
  // when the decision plane is enabled, otherwise a typed local outcome.
  // decisions.tsv rows are a caller concern on this surface.
  roleAdviceDecision = null,
  requestKey = null,
  routeFingerprint = null,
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
  // BL-013: bounded session-history signals — extracted once per route on the
  // hook-provided transcript path and merged into the route record. Degraded
  // input yields the zeroed struct; the route still resolves.
  const historySignals = await extractHistorySignalsAsync({
    transcriptPath,
    routeFingerprint,
    requestKey,
  });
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
    historySignals,
  });
  // TASK-007 (BL-009): playbook resolution rides the same route signals the
  // shared resolver just derived — the registry degrades to playbookId: null +
  // reason and never blocks the route. Merged at resolve time so hook and
  // helper emit the identical playbookId/workGroup.
  const playbookResolution = await resolvePlaybookRoute({
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
    targetFile: normalizedTarget,
    executionMode,
    escalationTriggers: routeSummary?.escalationTriggers ?? [],
    projectRoot: absoluteRoot,
    homeDir,
  });
  routeSummary.playbookId = playbookResolution.playbookId;
  routeSummary.workGroup = playbookResolution.workGroup;
  routeSummary.playbookReason = playbookResolution.reason;
  routeSummary.playbookLoad = playbookResolution.playbookLoad;
  // Playbook delivery parity with route-task.mjs: file/body/candidates ride
  // the route so the printed state carries the playbook text itself.
  routeSummary.playbookFile = playbookResolution.file ?? null;
  routeSummary.playbookCandidates = Array.isArray(playbookResolution.candidates) ? playbookResolution.candidates : null;
  // BL-010 (ARCH Task Contract): `path` = direct|handoff; `fastPathKind` is
  // the ARCH `none|small-feature|bug-fix` enum — named Kind because
  // routeSummary.fastPath already carries the FR-004 eligibility object.
  // The keys only land when a routing-table row claimed the prompt (workGroup
  // non-null): no-match/degraded routes keep the PLAYBOOK_ROUTE_KEYS-only
  // shape so stage-off routes never grow stray keys.
  if (playbookResolution.workGroup != null) {
    routeSummary.path = playbookResolution.path;
    routeSummary.fastPathKind = playbookResolution.fastPath;
  } else {
    delete routeSummary.path;
    delete routeSummary.fastPathKind;
  }
  const approachSelector = routeSummary?.approachSelector ?? null;

  // BL-018 (SPEC FR-006): fix-loop escalation — the same transition the hook
  // path runs in route-task.mjs. historySignals.fixLoopCount is
  // fingerprint-joined (same routeFingerprint/requestKey, never session-wide);
  // at debugLoopThreshold the lane deepens via the laneDeepening/
  // verificationDepth question, endpoint-down → deterministic fallback
  // (fallback:tier-bump), deeper-lane exhaustion → BLOCKED. Additive
  // escalatedLane/escalateReason/escalatedVerificationDepth fields — identical
  // names on both surfaces.
  const laneEscalationDue = isFixLoopEscalationDue({
    historySignals: routeSummary.historySignals,
    config: resolvedRuntimeConfig,
  });
  if (laneEscalationDue) {
    const escalationClient = escalationDecision?.ask
      ? null
      : createDecisionClient({
          config: resolvedRuntimeConfig,
          transport: decisionPlaneOptions?.transport,
          env: decisionPlaneOptions?.env,
          projectRoot: absoluteRoot,
          homeDir,
          now: decisionPlaneOptions?.now,
        });
    await applyFixLoopEscalation({
      routeSummary,
      routingContext: {
        promptText: normalizedPrompt,
        commandText: normalizedCommand,
        targetFile: normalizedTarget,
        taskType: inferredTaskType,
        intentMode,
      },
      previousRouteSummary,
      // Same-loop join key for the escalation record — the caller supplies it
      // (the same routeFingerprint the history extractor joins on); absent →
      // the record is stamped fingerprint-less and can never bind a prior
      // emission's exhaustion (escalate fresh, never fabricate 'blocked').
      routeFingerprint,
      config: resolvedRuntimeConfig,
      ask: escalationDecision?.ask
        ?? (escalationClient ? ({ batch }) => escalationClient.requestBatch(batch) : null),
      appendReceipt: escalationDecision?.appendReceipt ?? null,
      runtimeForensicsPresent: escalationDecision?.runtimeForensicsPresent
        ?? await (async () => {
          try {
            const records = await loadRegistry({ projectRoot: absoluteRoot, homeDir });
            return records.some((record) => record?.frontmatterValid && record?.playbookId === 'runtime-forensics');
          } catch {
            return false;
          }
        })(),
    });
  }

  // BL-019 (SPEC FR-001): fold the persisted measured map into the route —
  // measuredTier is always emitted (nullable); the authoritative modelTier
  // follows the map ONLY when tier-map.json says 'promote'. Absent/corrupt
  // artifact → static stays; never throws.
  await applyMeasuredTier({ projectRoot: absoluteRoot, routeSummary });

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


  // C89 TASK-005 (SPEC §6 FR-04): typed delegation advice consult — the
  // optional unic-decision round only ever answers the owner-bounded role
  // question; the deterministic fields the route already carries stay
  // authoritative and every failure records a typed advice.model outcome.
  // The consult seam defaults to the same decision client the plane uses.
  if (routeSummary?.delegationAdvice) {
    try {
      const roleAdviceClient = !roleAdviceDecision?.ask
        && resolveDecisionPlaneStage(resolvedRuntimeConfig) !== 'off'
        ? createDecisionClient({
            config: resolvedRuntimeConfig,
            transport: decisionPlaneOptions?.transport,
            env: decisionPlaneOptions?.env,
            projectRoot: absoluteRoot,
            homeDir,
            now: decisionPlaneOptions?.now,
          })
        : null;
      await applyRoleAdviceConsult({
        routeSummary,
        config: resolvedRuntimeConfig,
        ask: roleAdviceDecision?.ask
          ?? (roleAdviceClient ? ({ batch }) => roleAdviceClient.requestBatch(batch) : null),
        appendReceipt: roleAdviceDecision?.appendReceipt ?? null,
        override: roleAdviceDecision?.override ?? null,
        now: decisionPlaneOptions?.now ?? (() => Date.now()),
      });
    } catch (error) {
      degradedWarnings.push(
        `role-advice consult: unavailable (${error?.message ?? String(error)})`,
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
  // BL-013: precomputed bounded history struct — merged additively via the
  // shared resolver below. Absent/null → no field, byte-identical route.
  historySignals = null,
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
  const executionContract = applyTaskSemantics(buildExecutionContract(executionMode), classifyTaskSemantics({ promptText: routingContext.lastExplicitUserPromptText || routingContext.promptText, targetFile: routingContext.targetFile }));
  const continuousExecution = buildContinuousExecutionPolicy(autonomyLevel);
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
  const advisorIntent = classifyAdvisorRequest({
    promptText: routingContext.promptText,
    commandText: routingContext.commandText,
  });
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
    // C89 TASK-005 additive field — typed delegation advice shadow; present
    // only when subagentOrchestrator.roleAdvice.stage != 'off' (conditional
    // spread keeps the stage-off route byte-identical).
    ...(delegationAdvice ? { delegationAdvice } : {}),
    // FR-004 additive field — present only when the prompt is an advisor/reference/replan
    // request, so every other route stays byte-identical.
    ...(advisorIntent ? { advisorIntent } : {}),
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

// <lane-signals:begin> Folded-text lane cues shared by deriveExecutionScores/deriveExecutionMode.
// Three copies (taskRouting.js, route-task.mjs, skill-router.sh) — keep this block identical.
function foldLaneText(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
}

// A mechanical edit names its own change: a typo/punctuation fix, "from <n> to <m>" constant bump or
// a flag flip. A bare "fix" verb on such a request is not a failure signal.
function hasMechanicalEditCue(text) {
  const f = foldLaneText(text);
  return /\b(?:typos?|misspell\w*|spelling|chinh\s+ta)\b/.test(f)
    || /\b(?:from|tu)\s+(?:\d[\w.%]*|"[^"\n]*"|'[^'\n]*')\s+(?:to|len|thanh|xuong|sang)\s+(?:\d[\w.%]*|"[^"\n]*"|'[^'\n]*')/.test(f)
    || (/\b(?:flip|toggle|turn\s+(?:on|off)|bat|tat)\b/.test(f) && /\b(?:flag|switch|option|toggle)\b/.test(f))
    || /\b(?:flag|option|setting)\b[^.\n]{0,30}\b(?:to|thanh)\s+(?:true|false)\b/.test(f)
    || /\b(?:them|xoa|bo|add|remove|drop)\s+(?:a\s+|the\s+)?(?:dau\s+(?:cham|phay|hai\s+cham|ngoac)|period|comma|colon|semicolon|trailing\s+(?:comma|space|period))\b/.test(f);
}

// The cause is not known yet: a why-question, intermittent/hanging/leaking symptoms, an explicit ask to investigate.
function hasUnknownCauseCue(text) {
  const f = foldLaneText(text);
  return /\b(?:why|tai\s+sao|vi\s+sao|nguyen\s+nhan|root\s+cause|investigat\w*|dieu\s+tra|tim\s+(?:ra|hieu)|figure\s+out|work\s+out|find\s+out|diagnos\w*|leak(?:s|ing|ed)?|ro\s+ri|hangs|hanging|hung|freez\w*|stall\w*|deadlock\w*|treo|intermittent\w*|sporadic\w*|flaky|thinh\s+thoang|chap\s+chon|only\s+on\s+ci|on\s+ci\s+but|tren\s+ci\s+nhung|passes?\s+(?:locally|on\s+my)|chua\s+ro)\b/.test(f);
}

function hasFailureSymptomCue(text) {
  const f = foldLaneText(text);
  return /\b(?:fail\w*|crash\w*|hangs?|hung|treo|leak(?:s|ing|ed)?|ro\s+ri|stall\w*|freez\w*|slow|cham|errors?|loi|exception|flaky|intermittent\w*|thinh\s+thoang|climb\w*|grow\w*|tang\s+dan|timeouts?|khong\s+(?:chay|hoat\s+dong))\b/.test(f);
}

// Analysis-first: what would a change touch / which callers break / upgrade plan / enumerate users before removal.
function hasImpactAnalysisCue(text) {
  const f = foldLaneText(text);
  const hypo = /\b(?:if|when|once|before|neu|khi|truoc\s+khi)\b[^.?\n]{0,60}\b(?:renam\w*|drop\w*|remov\w*|delet\w*|deprecat\w*|upgrad\w*|migrat\w*|replac\w*|chang\w*|bump\w*|swap\w*|split|merge|move|doi|bo|xoa|nang|thay|chuyen|tach|gop)\b/.test(f);
  const plan = /\b(?:upgrade|migration|migrate|nang\s+cap)\b/.test(f) && /\b(?:plan|map|list|check|break|affected|ke\s+hoach|kiem\s+tra|liet\s+ke|anh\s+huong)\b/.test(f);
  const effect = /\b(?:break|breaks|affect\w*|impact\w*|ripple|downstream|touch)\b/.test(f);
  return /\bwhat\s+(?:else\s+)?(?:would|will|could|might|may)\s+(?:that|it|this|they)\s+(?:touch|affect|break|impact|change|hit)\b/.test(f)
    || /\bwhat\s+(?:could|would|might|may|will)\s+break\b/.test(f)
    || (effect && /\b(?:which|what|who|list|map|enumerate|identify)\b/.test(f) && (hypo || plan))
    || /\b(?:neu|khi)\b[^.?\n]{0,60}\banh\s+huong\b/.test(f)
    || /\bnang\s+(?:cap\s+)?[^.?\n]{1,40}?\s+(?:len|toi|sang)\s+[^.?\n]*\b(?:kiem\s+tra|anh\s+huong|break)\b/.test(f)
    || (/\b(?:liet\s+ke|list|enumerate|find\s+all|show\s+all)\b[^.?\n]{0,60}\b(?:cho|noi|usages?|uses|users?|callers?|call\s*sites?|references?|consumers?|dependents?)\b/.test(f)
      && /\b(?:truoc\s+khi|before)\b[^.?\n]*\b(?:drop|remove|delete|deprecat\w*|rename|bo|xoa|doi\s+ten)\b/.test(f))
    || /\bmap\s+out\b[^.?\n]*\b(?:tables?|services?|modules?|dependenc\w+|involved|touch\w*|depend\w*)\b/.test(f)
    || /\b(?:renam\w*|doi\s+ten)\b[^.?\n]*\b(?:everywhere|across\s+the\s+(?:repo|codebase)|khap\s+noi)\b/.test(f);
}

// Release / ship chain: publish, cut a release, push a tag, or verify before shipping.
function hasReleaseOrderCue(text) {
  const f = foldLaneText(text);
  return /\bnpm\s+publish\b|\bpublish\b[^.\n]{0,30}\b(?:npm|registry)\b|\b(?:phat\s+hanh|xuat\s+ban)\b/.test(f)
    || /\b(?:cut|tag|prepare|make|tao|chuan\s+bi)\s+(?:the\s+|a\s+|new\s+|1\s+)?(?:release|ban\s+phat\s+hanh)\b/.test(f)
    || /\bpush\s+(?:the\s+)?tags?\b|\bgit\s+tag\b|\bship\s+it\b/.test(f)
    || /\b(?:then|and\s+then|roi|sau\s+do)\s+(?:ship|release|publish|deploy)\b/.test(f)
    || (/\b(?:truoc\s+khi|before)\s+(?:we\s+|i\s+)?(?:ship|release|publish|merge|deploy|len\s+prod\w*|dua\s+len)\b/.test(f)
      && /\b(?:verify|verification|kiem\s+tra|check|test|tests|review|audit|soat|validate|run|chay)\b/.test(f));
}
// <lane-signals:end>

function deriveExecutionScores({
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
  // giúp tôi không?" are work-shaped questions, not consults. A bare
  // imperative wearing a question mark ("sửa file cho tôi?") keeps its lane.
  const folded = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
  const politeAsk = /\b(?:giup|giuong|ho|dum)\b[^\n?,;]{0,60}\b(?:khong|không)\s*[?!.]?\s*$/.test(folded)
    || /\bcho\b[^\n?,;]{0,60}\b(?:khong|không)\s*[?!.]?\s*$/.test(folded);
  const consultShape = /(?:^|[.!;\n]\s*)(?:should|shall)\s+(?:i|we)\s+(?!(?:i|we)\s)/.test(folded)
    || /\b(?:co|có)\s+(?:nen|can|phai)\s+/.test(folded)
    || /\b(?:chua|duoc khong|dung khong|khong nhi|nhi|roi)\s*[.!?]*\s*$/.test(folded)
    || (!politeAsk && /\b(?:khong|không)\s*[?.!]?\s*$/.test(folded))
    || /\bchi\s+(?:hoi|tu\s+van|giai\s+thich|xem)\b/.test(folded);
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
    .replace(new RegExp(`\\bwhether\\b[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;\\n]|$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])(?:[^.,;\\n\u2014]*?(?:\\s*,\\s*(?:(?:or|and|nor|hay|hoac|va)\\s+)?|\\s+(?:or|nor|hay|hoac)\\s+)(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh|restart|manipulate|resume|push|merge|publish|touch|alter|reset|rollback|revert|commit|kill|release|tag)(?![A-Za-z0-9_]))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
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
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|not|never|no)\\s+(?!only\\b)${TAIL}`, 'g'), ' ')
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
function maskTonedNonVerbs(text = '') {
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
function softenEnglishNouns(text = '') {
  return String(text).replace(/(?<!\b(?:do|does|doing|perform|finish|complete|handle|start|get|try)\s+)\b(the|a|an|any|this|that|these|those|my|our|your|its|their|his|her)\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|rename|change|write|build|make|install|run|deploy|execute|edit)\b/gi, '$1 _ ');
}
function softenAmbiguousVerbs(folded = '') {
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
function ambiguousVerbOrder(text = '') {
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
    .replace(new RegExp(`\\bwhether\\b[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;\\n]|$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])(?:[^.,;\\n\u2014]*?(?:\\s*,\\s*(?:(?:or|and|nor|hay|hoac|va)\\s+)?|\\s+(?:or|nor|hay|hoac)\\s+)(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh|restart|manipulate|resume|push|merge|publish|touch|alter|reset|rollback|revert|commit|kill|release|tag)(?![A-Za-z0-9_]))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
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
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|not|never|no)\\s+(?!only\\b)${TAIL}`, 'g'), ' ')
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
    // mutation verb is a real order. These strips run LAST so a real
    // imperative mid-sentence ("sửa file X cho tôi") still survives.
    .replace(/\b(?<!\b(?:which|what|how)\s[^.,;?]{0,30})(?:should|shall)\s+(?:i|we)\s+[^\n?]*[?]?/g, ' ')
    .replace(/[^\n.,;?]{0,80}\b(?:chua|duoc khong|dung khong|khong nhi|nhi|roi|a)\s*[?]?\s*$/g, ' ')
    .replace(/^(?!.*\b(?:giup|giuong|cho|ho|dum)\b)[^\n.,;?]{0,80}\b(?:khong|không)\s*[?]?\s*$/g, ' ')
    .replace(/\b(?:co|có)\s+(?:nen|can|phai)\s+[^\n?]*[?]?/g, ' ');
  return /(?<![A-Za-z0-9_])(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![A-Za-z0-9_])/.test(residue);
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
    || /\b(?:la gi|duoc khong)\s*$/.test(foldedPromptText)
    // Field telemetry (3.4.81 audit): a what-is question mid-prompt ("… là gì, …") and a leading
    // explanation request ("giải thích …", "explain …") ask for an answer. Both still pass the
    // hasMutationOrder/targetFile veto below, so "giải thích rồi sửa luôn" stays an order.
    || /\bla gi\s*(?:[,.?!;:\n]|$)/.test(foldedPromptText)
    || /^(?:hay\s+|vui\s+long\s+|lam\s+on\s+|please\s+)?(?:giai\s+thich|explain)\b/.test(foldedPromptText)
    // C85-019: Vietnamese status/consult tails without a '?' — "… chưa",
    // "… chưa nhỉ", "… không nhỉ", "… đúng không". A question about a defect
    // must not mint the bug-fix floor's write/repro debt.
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
  // hook?" consult. A targetFile still vetoes.
  // C85-019b: leading interrogative alone does NOT consult — "How do I fix X?"
  // still carries the verb (a how-to ask is handled below by the no-mutation
  // residue path when the verb is genuinely absent). Consult requires either
  // a leading interrogative or a question tail AND no surviving imperative.
  const consultationOnlySignal = questionShapedPrompt
    && !hasMutationOrder({ promptText, commandText })
    && !targetFile;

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

async function readAutoRouteFlag(rootDir) {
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
    promptNormalizedText: buildRouteSignalText(promptText),
    commandRawText: String(commandText || '').toLowerCase(),
    commandNormalizedText: buildRouteSignalText(commandText),
    fileText: String(targetFile || '').toLowerCase(),
  };
  const autoRoute = await readAutoRouteFlag(rootDir);
  const scoredEntries = ROUTE_CATALOG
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
    || /(?<![A-Za-z0-9_])(sửa|đổi|thay|chỉnh|fix|lỗi|bug|debug|implement|cài|thêm|review|kiểm tra|soát|đăng nhập)(?![A-Za-z0-9_])/.test(raw);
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

// --- C89 TASK-005 (SPEC §6 FR-04, §11): typed delegation advice (shadow) ------
// Wraps the single route owner (deriveDelegationRecommendation above) — never
// a second router, never a spawn path. Gated on
// `subagentOrchestrator.roleAdvice.stage` ('off'/malformed → null, zero cost);
// any other stage emits the typed advisory struct. The optional unic-decision
// consult (applyRoleAdviceConsult) only ever answers an owner-bounded enum
// question; deterministic fields stay authoritative and every failure records
// a typed outcome on advice.model — never silent.
export const DELEGATION_ADVICE_POLICY_VERSION = 'role-advice.v1';
export const DELEGATION_ADVICE_DECISION_KEY = 'route.delegation-role.v1';
// SPEC §6 initial role vocabulary — maps onto existing frontmatter agents,
// no new agent file (retriever/reviewer reserved for role-bearing lanes;
// C89-006 consumes role+contextMode only as advisory unless host-verified).
export const DELEGATION_ADVICE_ROLES = Object.freeze(['retriever', 'reasoner', 'reviewer']);
export const DELEGATION_ADVICE_CONTEXT_MODES = Object.freeze(['isolated', 'curated']);

// Delegation hint → {role, contextMode, reasonCode}. The owner hints all carry
// reasoning work; the noisy debug lane needs isolation from the noisy loop,
// the plan/feature lanes need the curated indexed bundle.
const DELEGATION_HINT_ROLES = Object.freeze({
  'ukit-small-task-maintainer': { role: 'reasoner', contextMode: 'isolated', reasonCode: 'small-task-maintenance' },
  'subagent-driven-development': { role: 'reasoner', contextMode: 'curated', reasonCode: 'planned-batch-execution' },
  'bug-debugger': { role: 'reasoner', contextMode: 'isolated', reasonCode: 'noisy-debug-loop' },
  'feature-implementer': { role: 'reasoner', contextMode: 'curated', reasonCode: 'broad-implementation-lane' },
});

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

function delegationRiskFloorSignals(routeSummary) {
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

// C91-022 (W3-TR3): the probe stays a health check but must not re-parse ~23MB
// of index artifacts on every routed prompt. Results are cached per index-dir
// fingerprint (entry names + mtime + size of each *.json artifact), so an
// unchanged index costs O(#files) stats and zero parses; any artifact change
// shifts the fingerprint and re-probes. The cache is bounded so long-running
// hosts probing many roots never grow it without limit.
const INDEX_PROBE_CACHE_MAX = 64;
const indexProbeCache = new Map();

async function fingerprintIndexDir(indexDir, entries) {
  const jsonEntries = entries.filter((entry) => entry.endsWith('.json')).sort();
  const parts = [];
  for (const entry of jsonEntries) {
    try {
      const stat = await fs.stat(path.join(indexDir, entry));
      parts.push(`${entry}:${stat.mtimeMs}:${stat.size}`);
    } catch {
      parts.push(`${entry}:missing`);
    }
  }
  return parts.join('|');
}

async function findUnreadableIndexArtifact(rootDir) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  let entries;
  try {
    entries = await fs.readdir(indexDir);
  } catch {
    return null;
  }

  const fingerprint = await fingerprintIndexDir(indexDir, entries);
  const cacheKey = `${indexDir}\0${fingerprint}`;
  if (indexProbeCache.has(cacheKey)) {
    return indexProbeCache.get(cacheKey);
  }

  let unreadable = null;
  for (const entry of entries) {
    if (!entry.endsWith('.json')) {
      continue;
    }

    try {
      JSON.parse(await fs.readFile(path.join(indexDir, entry), 'utf8'));
    } catch (error) {
      unreadable = new Error(`${entry}: ${error?.message ?? String(error)}`);
      break;
    }
  }

  if (indexProbeCache.size >= INDEX_PROBE_CACHE_MAX) {
    indexProbeCache.clear();
  }
  indexProbeCache.set(cacheKey, unreadable);
  return unreadable;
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
  'uiux',
  'frontend-vue',
  'backend-api',
  'postgres',
  'sql-optimization-patterns',
]);
