import { foldLaneText, hasMechanicalEditCue, hasUnknownCauseCue, hasFailureSymptomCue, hasImpactAnalysisCue, hasReleaseOrderCue, repairAsFix } from '../../template_project/.claude/ukit/index/lane-signals.mjs';
// Pure duplicates collapsed in v4: the shipped route-task.mjs is the single source for these helpers.
import {
  ambiguousVerbOrder,
  applyRoleAdviceConsult,
  applySafeUpwardBias,
  buildContinuationState,
  buildContinuousExecutionPolicy,
  buildExecutionModeCandidates,
  classifyAdvisorRequest,
  countDelegationContextBreadth,
  delegationRiskFloorSignals,
  deriveContextDocs,
  deriveContextMode,
  deriveDelegationRecommendation,
  deriveExecutionScores,
  deriveSkillPriorityBoost,
  deriveTypedDelegationAdvice,
  formatModelRolesBlock,
  getSignalTexts,
  hasConcreteTaskSignal,
  hasDocsSpecificTaskSignal,
  hasExplicitStatusUpdateSignal,
  hasHandoffClearSignal,
  hasHandoffSignal,
  hasOpenEndedStatusSignal,
  hasStatusUpdateSignal,
  hasTaskQueueNextSignal,
  isCodeIndexedTarget,
  isDocsTarget,
  isStandaloneNonIndexedTarget,
  isStatusFileTarget,
  isTasksFileTarget,
  isTestLikeFile,
  maskTonedNonVerbs,
  mentionsTargetDoc,
  pathExists,
  readAutoRouteFlag,
  shouldEmitPrincipleIndex,
  shouldKeepRouteEntryForIntent,
  shouldUseIndexedContext,
  softenAmbiguousVerbs,
  softenEnglishNouns,
  stripShellQuotes,
  summarizeCompactList,
  unique,
} from '../../template_project/.claude/ukit/index/route-task.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { ROUTE_CATALOG } from './routeCatalog.js';
import { buildRouteSignalText } from './languageTools.js';
import { resolveContext } from './resolveContext.js';
import { deriveVerificationPlan } from './verificationPlan.js';
import { isSharedImpactFile } from './impactCatalog.js';
import {
  CONTRACT_RISK_PROFILES,
  EXECUTION_MODE_ORDER,
  buildExecutionContract,
} from '../core/executionContracts.js';
import { resolveModelRoles, readMergedRuntimeConfig, resolveConfigStage, resolveSubagentOrchestratorStage } from '../core/runtimeConfig.js';
import { runShadowDecisions } from '../decision/shadow.js';
import { decideAcceptance, resolveAcceptPolicy } from '../decision/accept.js';
import { logAcceptOutcome } from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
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
  buildExecutionPlan,
  ROUTE_SHADOW_QUESTIONS,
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
5. Work the lead list until it is empty: name the root cause as a searchable
   pattern; search callers, sibling paths and the shared helper/contract in one
   parallel read-only batch — each match is a lead. Same cause → fix it
   (one edit at a time), add leads the fix exposes; never ask "sửa luôn không?".
   Other cause met on the way, behaviour stated by code/tests/docs, local fix →
   fix + report it with its impact (crash, hang, wrong data); crash/hang with
   unstated output → smallest guard, named as an assumption; other product
   choices or irreversible steps → report with options. No repo-wide scan. Before
   replying, do what you'd recommend and can safely do now (fix a test command
   you worked around); leave only owner-only items.
6. After the last edit: the repro, then
   \`node .claude/ukit/index/test-batches.mjs run --changed\` (picks
   the affected tests), not the bare runner; a failure in scope reopens the
   list; "not verified" = not done.
7. Keep the rejected hypotheses — one line each, why ruled out. When rejections on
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
teardown, data isolated before import (testing-quality); after the
last edit \`node .claude/ukit/index/test-batches.mjs run --changed\` picks
the affected tests; full suite: same command without --changed.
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
    signalText: buildRouteSignalText(repairAsFix(normalizedPrompt), normalizedCommand),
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

  // v4 M3 S3: opt-in accept path (decisionPlane.accept.enabled). Default config never
  // enters; a validated, confident, in-candidate answer replaces the deterministic
  // intent.kind, anything else keeps it with a typed reason. Receipt records the
  // previous value, contract version and observed model.
  const acceptPolicy = resolveAcceptPolicy(resolvedRuntimeConfig, decisionPlaneStage);
  if (acceptPolicy.enabled && !routeSummary?.intent?.kind) {
    // route schema off → no deterministic intent.kind baseline to replace; no gateway spend.
    const { receipt } = decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: null, policy: acceptPolicy });
    routeSummary.decisionPlane = { ...(routeSummary.decisionPlane ?? { stage: decisionPlaneStage }), accept: receipt };
  } else if (acceptPolicy.enabled) {
    try {
      const question = ROUTE_SHADOW_QUESTIONS.find((q) => q.decisionKey === 'route.intent-kind.v1');
      const { family, ...wire } = question;
      const acceptClient = createDecisionClient({
        config: resolvedRuntimeConfig,
        transport: decisionPlaneOptions?.transport,
        env: decisionPlaneOptions?.env,
        projectRoot: absoluteRoot,
        homeDir,
        now: decisionPlaneOptions?.now,
      });
      const result = await acceptClient.requestBatch({
        batchId: `route-accept-${Date.now().toString(36)}`,
        boundary: 'route',
        statePacket: {
          stateVersion: 1,
          taskClass: inferredTaskType ?? 'unknown',
          intentSignals: intentMode ? [intentMode] : [],
          targetClass: normalizedTarget ? 'file-target' : 'no-target',
          execution: executionMode ? { mode: executionMode } : {},
          riskSignals: routeSummary?.riskFloor?.codes ?? [],
        },
        questions: [wire],
      });
      const highRisk = routeSummary?.riskFloor?.floor === 'high-risk';
      const outcome = decideAcceptance({
        decisionKey: wire.decisionKey,
        deterministicValue: routeSummary.intent.kind,
        candidates: wire.candidates,
        result,
        policy: acceptPolicy,
        // a model answer may never relax a high-risk route to read-only informational
        guard: (value) => !(highRisk && value === 'informational'),
      });
      if (outcome.applied) routeSummary.intent = { ...routeSummary.intent, kind: outcome.value };
      routeSummary.decisionPlane = { ...(routeSummary.decisionPlane ?? { stage: decisionPlaneStage }), accept: outcome.receipt };
      if (outcome.applied || outcome.choice) {
        await logAcceptOutcome(absoluteRoot, outcome, decisionPlaneStage);
      }
      if (outcome.choice) {
        degradedWarnings.push(`decision-plane accept: equivalent options, owner picks (Recommended first): ${outcome.choice.options.map((o) => o.value).join(' | ')}`);
      } else if (!outcome.applied && outcome.reason !== 'accept-disabled') {
        degradedWarnings.push(`decision-plane accept: deterministic kept (${outcome.reason})`);
      }
    } catch (error) {
      degradedWarnings.push(`decision-plane accept: unavailable (${error?.message ?? String(error)})`);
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
  // v4 M1: one canonical ExecutionPlan (contract + task semantics + planVersion).
  const executionContract = buildExecutionPlan({ executionMode, promptText: routingContext.lastExplicitUserPromptText || routingContext.promptText, targetFile: routingContext.targetFile });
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
  const raw = repairAsFix(promptText).toLowerCase().trim();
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
  const consultShape = /(?:^|[.!;\n][^\S\n]*)(?:should|shall)\s+(?:i|we)\s+(?!(?:i|we)\s)/.test(folded)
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
  if (!strongQuestion && !consultShape && /(?:^|[.!;\n][^\S\n]*)(?:please\s+)?(?:optimi[sz]e|speed\s+up|toi\s+uu|tang\s+toc)\b/.test(folded)) return false; // "… is slow. Optimize it.": the statement's "is" is no question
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
  const folded = `${repairAsFix(promptText)}\n${commandText ?? ''}`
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
    || /(?:^|[.,;\n][^\S\n]*)(?:should|shall)\s+(?:i|we|you)\b/.test(trimmed)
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
    .replace(/(?:^|[.,;\n][^\S\n]*)(?:should|shall)\s+(?:i|we|you)\b[^.,;\n?]*/g, ' ')
    .replace(/\bchi\s+(?:tu\s+van|hoi|giai\s+thich|xem|la\s+cau\s+hoi|can|la)\b[^.,;\n]*/g, ' ')
    .replace(/\b(?:just|only|simply)\s+(?:advis\w*|asking?|a\s+question|answering?|explaining?|consulting|reporting)\b[^.,;\n]*/g, ' ')
    .replace(/\badvisory\s+only\b[^.,;\n]*/g, ' ')
    .replace(new RegExp(`\\bkeep\\s+[^\\n.,;]{0,60}\\b(?:unchanged|as\\s+is|the\\s+same|intact)\\b${TAIL}`, 'g'), ' ');
  const mutationOrder = /(?<![A-Za-z0-9_])(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![A-Za-z0-9_])/.test(residue);
  return !mutationOrder;
}

function hasMutationOrder({ promptText = '', commandText = '' } = {}) {
  const folded = `${maskTonedNonVerbs(repairAsFix(promptText))}\n${commandText ?? ''}`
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
    .replace(/\b(?:gi|nao)(?<=\b(?:con|co)\b[^.?!,;:\n]{0,40}(?:gi|nao))\s+them(?:\s+nua)?(?:\s+(?:khong|ko))?\s*(?=[?.!,;:\n]|$)|\bthem\s+nua\s+(?:khong|ko)\s*(?=[?.!\n]|$)/g, ' ')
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
    .replace(/(?:^|[.,;\n][^\S\n]*)(?:should|shall)\s+(?:i|we|you)\b[^.,;\n?]*/g, ' ')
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
  const raw = `${repairAsFix(promptText)}\n${commandText ?? ''}`.toLowerCase();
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

function executionModeRank(mode = '') {
  const index = EXECUTION_MODE_ORDER.indexOf(mode);
  return index >= 0 ? index : EXECUTION_MODE_ORDER.length;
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

async function selectActiveSkills({ rootDir, promptText, commandText, targetFile, intentMode = null }) {
  const routeSignals = {
    promptRawText: repairAsFix(promptText).toLowerCase(),
    promptNormalizedText: buildRouteSignalText(repairAsFix(promptText)),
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

function deriveIntentMode({ promptText = '', commandText = '', targetFile = null } = {}) {
  const lower = buildRouteSignalText(repairAsFix(promptText), commandText);
  const raw = `${repairAsFix(promptText)}\n${commandText ?? ''}`.toLowerCase();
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
  const lower = buildRouteSignalText(repairAsFix(promptText), commandText);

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

export { applyRoleAdviceConsult, classifyAdvisorRequest, deriveTypedDelegationAdvice, formatModelRolesBlock, shouldEmitPrincipleIndex };
