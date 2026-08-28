import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildRuntimePaths } from './runtimePaths.js';
import { loadShippedCompactBudget } from './compact/contextBudget.js';

const require = createRequire(import.meta.url);
const { version: PACKAGE_VERSION } = require('../../package.json');

// legacy: 'antigravity' stays valid — Antigravity adapter removed in v2.2.0, but an existing
// config.json naming it must not become invalid.
const VALID_AGENTS = new Set(['claude-code', 'codex', 'antigravity', 'opencode', 'omp']);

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

function pushNonEmptyStringError(errors, value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${label} must be a non-empty string.`);
  }
}

export function buildDefaultRuntimeConfig(overrides = {}) {
  const safeOverrides = isPlainObject(overrides) ? overrides : {};

  return mergeObjects({
    version: PACKAGE_VERSION,
    agent: 'claude-code',
    autonomy: {
      level: 'balanced',
      affectVerification: true,
      affectDelegation: true,
    },
    compact: {
      enabled: true,
      tokenThreshold: loadShippedCompactBudget().tokenThreshold,
      contextRotDetection: true,
      askBeforeDrop: true,
      agentContext: {
        enabled: true,
        decisionAgent: 'ukit-small-task-maintainer',
        executionMode: 'sidecar-parallel',
        mustNotBlockMainTask: true,
        targets: {
          claude: { autoCompact: true, mode: 'precompact-reinject', preserveExistingHooks: true },
          opencode: { autoCompact: true, mode: 'native-auto-prune', preserveExistingCompaction: true },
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
    },
    router: {
      enabled: true,
      defaultModel: 'claude-sonnet-5',
      advisorModel: 'claude-opus-5',
      advisorEnabled: true,
      maxAdvisorCalls: 3,
    },
    orchestration: {
      enabled: true,
      orchestratorModel: 'claude-sonnet-5',
      advisorEnabled: true,
      contracts: {
        'tiny-fix': {
          maxReadPasses: 0,
          maxContextPulls: 0,
          verificationPolicy: 'minimal-or-targeted',
          completionRule: 'never-claim-done-without-write',
          delegationPolicy: 'disallow',
        },
        'local-fix': {
          maxReadPasses: 1,
          maxContextPulls: 1,
          verificationPolicy: 'targeted-if-covered',
          completionRule: 'require-write',
          delegationPolicy: 'disallow',
        },
        'local-build': {
          maxReadPasses: 2,
          maxContextPulls: 1,
          verificationPolicy: 'targeted-if-covered',
          completionRule: 'require-write-and-verification',
          delegationPolicy: 'disallow-by-default',
          postEditReviewPolicy: 'sidecar-non-blocking',
        },
        'find-cause': {
          maxReadPassesBeforeReassess: 3,
          verificationPolicy: 'root-cause-then-targeted',
          completionRule: 'never-claim-fixed-without-write-and-verification',
          delegationPolicy: 'allow-specialized-debug-lane',
        },
        'shared-edit': {
          maxReadPasses: 2,
          maxContextPulls: 2,
          verificationPolicy: 'targeted-then-widen-on-risk',
          completionRule: 'require-write-and-verification',
          delegationPolicy: 'allow-qualified-sidecar',
          postEditReviewPolicy: 'sidecar-non-blocking',
        },
        'map-impact': {
          maxReadPasses: 3,
          maxContextPulls: 3,
          verificationPolicy: 'impact-first-then-targeted-then-widen-on-risk',
          completionRule: 'require-impact-evidence-before-edit-claim',
          delegationPolicy: 'allow-impact-sidecar',
        },
        'review-release': {
          verificationPolicy: 'evidence-first',
          completionRule: 'report-findings-not-implementation',
          delegationPolicy: 'allow-review-sidecar',
        },
      },
      modelTiers: {
        lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite' },
        code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code' },
        smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart' },
        vision: {
          claudeModel: 'unic-vision',
          genericModel: 'unic-vision',
          fallbackModel: 'claude-sonnet-5',
          capabilityTier: true,
          note: 'Capability tier, not a cost tier. Orthogonal to lite/code/smart — never insert into escalation.tierOrder. fallbackModel is used when unicMode is off.',
        },
      },
      escalation: {
        enabled: true,
        debugLoopThreshold: 2,
        tierOrder: ['lite', 'code', 'smart'],
        cap: 'smart',
      },
    },
    memory: {
      enabled: true,
      autoCapture: true,
      progressiveRetrieval: true,
      maxInjectionTokens: 1000,
      archiveAfterDays: 30,
      maxSessions: 20,
      redactSecrets: true,
    },
    validation: {
      enabled: true,
      autoRetry: true,
      maxRetries: 1,
      confidenceThreshold: 50,
    },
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
    subagents: {
      enabled: true,
      smallTaskModel: 'unic-lite',
      smallTaskAgent: 'ukit-small-task-maintainer',
      diffReviewEnabled: true,
      diffReviewAgent: 'code-reviewer',
      diffReviewModel: 'unic-smart',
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
  }, safeOverrides);
}

export function validateRuntimeConfig(config) {
  const errors = [];

  if (!isPlainObject(config)) {
    return { valid: false, errors: ['Runtime config root must be an object.'] };
  }

  if (typeof config.version !== 'string' || config.version.trim() === '') {
    errors.push('version must be a non-empty string.');
  }

  const VALID_AUTONOMY_LEVELS = new Set(['conservative', 'balanced', 'free-run']);
  if (!isPlainObject(config.autonomy)) {
    errors.push('autonomy must be an object.');
  } else {
    if (!VALID_AUTONOMY_LEVELS.has(config.autonomy.level)) {
      errors.push(`autonomy.level must be one of: ${[...VALID_AUTONOMY_LEVELS].join(', ')}.`);
    }
    pushBooleanError(errors, config.autonomy.affectVerification, 'autonomy.affectVerification');
    pushBooleanError(errors, config.autonomy.affectDelegation, 'autonomy.affectDelegation');
  }

  if (!VALID_AGENTS.has(config.agent)) {
    errors.push(`agent must be one of: ${[...VALID_AGENTS].join(', ')}.`);
  }

  if (!isPlainObject(config.compact)) {
    errors.push('compact must be an object.');
  } else {
    pushBooleanError(errors, config.compact.enabled, 'compact.enabled');
    pushPositiveNumberError(errors, config.compact.tokenThreshold, 'compact.tokenThreshold');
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
  }

  if (!isPlainObject(config.router)) {
    errors.push('router must be an object.');
  } else {
    pushBooleanError(errors, config.router.enabled, 'router.enabled');
    if (typeof config.router.defaultModel !== 'string' || config.router.defaultModel.trim() === '') {
      errors.push('router.defaultModel must be a non-empty string.');
    }
    if (typeof config.router.advisorModel !== 'string' || config.router.advisorModel.trim() === '') {
      errors.push('router.advisorModel must be a non-empty string.');
    }
    pushBooleanError(errors, config.router.advisorEnabled, 'router.advisorEnabled');
    pushPositiveNumberError(errors, config.router.maxAdvisorCalls, 'router.maxAdvisorCalls');
  }

  if (!isPlainObject(config.orchestration)) {
    errors.push('orchestration must be an object.');
  } else {
    pushBooleanError(errors, config.orchestration.enabled, 'orchestration.enabled');
    pushNonEmptyStringError(errors, config.orchestration.orchestratorModel, 'orchestration.orchestratorModel');
    pushBooleanError(errors, config.orchestration.advisorEnabled, 'orchestration.advisorEnabled');
    if (!isPlainObject(config.orchestration.contracts)) {
      errors.push('orchestration.contracts must be an object.');
    }
  }

  if (!isPlainObject(config.memory)) {
    errors.push('memory must be an object.');
  } else {
    pushBooleanError(errors, config.memory.enabled, 'memory.enabled');
    pushBooleanError(errors, config.memory.autoCapture, 'memory.autoCapture');
    pushBooleanError(errors, config.memory.progressiveRetrieval, 'memory.progressiveRetrieval');
    pushPositiveNumberError(errors, config.memory.maxInjectionTokens, 'memory.maxInjectionTokens');
    pushPositiveNumberError(errors, config.memory.archiveAfterDays, 'memory.archiveAfterDays');
    pushPositiveNumberError(errors, config.memory.maxSessions, 'memory.maxSessions');
    pushBooleanError(errors, config.memory.redactSecrets, 'memory.redactSecrets');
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

export async function inspectRuntimeConfig(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  let exists = false;
  let rawConfig = null;
  let parseError = null;

  try {
    const raw = await fs.readFile(runtimePaths.configPath, 'utf8');
    exists = true;
    rawConfig = JSON.parse(raw);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      exists = true;
      parseError = error?.message ?? String(error);
    }
  }

  const config = buildDefaultRuntimeConfig(rawConfig ?? {});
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
  };
}

export async function loadRuntimeConfig(projectRoot) {
  const inspection = await inspectRuntimeConfig(projectRoot);
  if (inspection.exists && !inspection.valid) {
    console.warn(`[UKit] Invalid UKit runtime config: ${inspection.errors.join('; ')}`);
    return buildDefaultRuntimeConfig();
  }
  return inspection.config;
}
