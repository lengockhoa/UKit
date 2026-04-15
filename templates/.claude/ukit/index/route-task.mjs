#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  resolveContext,
  buildCodeIndex,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';

const MAX_ACTIVE_ROUTE_SKILLS = 2;

async function main() {
  const args = process.argv.slice(2);
  const rootDir = getRootDir(args);
  const sharedStatePath = path.join(rootDir, '.claude', 'ukit', 'skill-router-state.json');
  const routeCachePath = path.join(rootDir, '.claude', 'ukit', 'route-cache.json');
  const previousState = await readJson(sharedStatePath, {});
  const targetFile = readFlagValue(args, '--target');
  const taskType = readFlagValue(args, '--type');
  const commandText = readFlagValue(args, '--tool-command') ?? '';
  const lastPrompt = readFlagValue(args, '--last-prompt')
    ?? previousState?.routingContext?.lastExplicitUserPromptText
    ?? '';
  const adapter = readFlagValue(args, '--adapter') ?? inferAdapterFromInvocation(process.argv[1] || '');
  const commandNamespace = adapter === 'codex' ? '.codex' : '.claude';
  const promptText = args
    .filter((arg, index) => !isFlagOrValue(args, index))
    .join(' ')
    .trim();

  if (!promptText && !commandText && !targetFile) {
    console.error('Usage: node .codex/ukit/index/route-task.mjs "<prompt>" [--tool-command <cmd>] [--target <file>] [--type trivial|simple|non-trivial] [--adapter codex|claude]');
    process.exitCode = 1;
    return;
  }

  const indexGeneratedAtMs = await ensureFreshIndex({
    rootDir,
    logPrefix: 'route',
  });

  const preparedRoute = await prepareTaskRoute({
    rootDir,
    promptText,
    commandText,
    targetFile,
    taskType,
    lastExplicitUserPromptText: lastPrompt,
    commandNamespace,
  });
  const requestKey = buildRouteRequestKey({
    commandNamespace,
    indexGeneratedAtMs,
    activeSkills: preparedRoute.activeSkills,
    routingContext: preparedRoute.routingContext,
  });
  const reusableState = reuseSharedRouteState({
    previousState,
    requestKey,
  });
  if (reusableState) {
    const sharedState = {
      ...reusableState,
      source: 'task-route',
      ts: Date.now(),
      requestKey,
      indexGeneratedAtMs,
    };
    await writeJson(sharedStatePath, sharedState);
    await writeRecentCacheEntry(routeCachePath, sharedState, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
    printRouteState(sharedState);
    return;
  }

  const cachedRouteState = reuseSharedRouteState({
    previousState: await readRecentCacheEntry(routeCachePath, requestKey, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
      touch: true,
    }),
    requestKey,
  });
  if (cachedRouteState) {
    const sharedState = {
      ...cachedRouteState,
      source: 'task-route',
      ts: Date.now(),
      requestKey,
      indexGeneratedAtMs,
    };
    await writeJson(sharedStatePath, sharedState);
    await writeRecentCacheEntry(routeCachePath, sharedState, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
    printRouteState(sharedState);
    return;
  }

  const route = await finalizeTaskRoute({
    rootDir,
    commandNamespace,
    preparedRoute,
  });

  const sharedState = createSharedRouteState({
    route,
    source: 'task-route',
    requestKey,
    indexGeneratedAtMs,
  });
  await writeJson(sharedStatePath, sharedState);
  await writeRecentCacheEntry(routeCachePath, sharedState, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  });

  printRouteState(sharedState);
}

async function ensureFreshIndex({ rootDir, logPrefix }) {
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = lastRefreshMs === null
    || (Date.now() - lastRefreshMs) > DEFAULT_INDEX_CACHE_MAX_AGE_MS;

  if (!stale) {
    return lastRefreshMs;
  }

  await buildCodeIndex({ rootDir });
  if (lastRefreshMs !== null) {
    console.log(`[ukit:${logPrefix}] stale index refreshed (last=${new Date(lastRefreshMs).toISOString()})`);
  } else {
    console.log(`[ukit:${logPrefix}] stale index refreshed (no previous cache timestamp)`);
  }
  return getIndexArtifactGeneratedAt({ rootDir });
}

async function prepareTaskRoute({
  rootDir = process.cwd(),
  promptText = '',
  commandText = '',
  targetFile = null,
  taskType = null,
  lastExplicitUserPromptText = '',
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const normalizedPrompt = String(promptText || '').trim();
  const normalizedCommand = String(commandText || '').trim();
  const normalizedTarget = normalizeRelativeFile(absoluteRoot, targetFile);
  const activeSkills = await selectActiveSkills({
    rootDir: absoluteRoot,
    promptText: normalizedPrompt,
    commandText: normalizedCommand,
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
  });
  const preservedPrompt = normalizedPrompt || String(lastExplicitUserPromptText || '').trim();

  return {
    rootDir: absoluteRoot,
    activeSkills,
    routingContext: {
      promptText: normalizedPrompt,
      lastExplicitUserPromptText: preservedPrompt,
      commandText: normalizedCommand,
      targetFile: normalizedTarget,
      contextIntent,
      taskType: inferredTaskType,
    },
  };
}

async function finalizeTaskRoute({
  rootDir = process.cwd(),
  commandNamespace = '.claude',
  preparedRoute,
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
  const contextResult = contextIntent || normalizedTarget
    ? await resolveContext({
        rootDir: absoluteRoot,
        intent: contextIntent,
        targetFile: normalizedTarget,
        taskType: inferredTaskType,
      })
    : null;
  const enrichedContextResult = expandRouteContext(contextResult);
  const verificationPlan = await deriveVerificationPlan({
    rootDir: absoluteRoot,
    intent: contextIntent,
    targetFile: normalizedTarget,
    taskType: inferredTaskType,
    contextResult: enrichedContextResult,
    skillIds: selectedIds,
  });
  const contextCommand = buildHelperCommand({ commandNamespace, scriptName: 'resolve-context.mjs', intent: contextIntent, targetFile: normalizedTarget, taskType: inferredTaskType });
  const verifyCommand = buildHelperCommand({ commandNamespace, scriptName: 'verify-context.mjs', intent: contextIntent, targetFile: normalizedTarget, taskType: inferredTaskType });
  const contextRecommendation = {
    command: contextCommand,
    preview: enrichedContextResult ? summarizeContext(enrichedContextResult) : null,
  };
  const verificationRecommendation = {
    ...verificationPlan,
    helperCommand: verifyCommand,
  };
  const routeSummary = buildRouteSummary({
    activeSkills,
    routingContext,
    contextRecommendation,
    verificationRecommendation,
  });

  return {
    activeSkills,
    routingContext,
    contextRecommendation,
    verificationRecommendation,
    nextAction: routeSummary.nextAction,
    routeSummary,
  };
}

function printRouteState(state) {
  console.log('[ukit:route]');
  console.log(`skills: ${(state.activeSkills ?? []).map((item) => item.id).join(', ') || 'none'}`);
  console.log(`summary: ${state.routeSummary?.line || 'none'}`);
  if (state.routeSummary?.helperHint && !state.routeSummary?.nextActionCommand) {
    console.log(`helper: ${state.routeSummary.helperHint}`);
  }
}

const ROUTE_CATALOG = [
  {
    id: 'discover-security',
    path: '.claude/skills/discover-security/SKILL.md',
    order: 0,
    signals: [
      { type: 'prompt', regex: /\b(auth|authorization|permission|secret|token|security|validation|sanitize|injection|xss|csrf)\b/i, score: 4 },
      { type: 'command', regex: /\b(audit|npm audit|pnpm audit|yarn audit)\b/i, score: 3 },
      { type: 'file', regex: /\b(auth|security|secret|token|permission|credential|session)\b/i, score: 3 },
    ],
  },
  {
    id: 'code-review',
    path: '.claude/skills/code-review/SKILL.md',
    order: 1,
    signals: [
      { type: 'prompt', regex: /\b(review|audit|regression|diff|pr feedback|code review|kiểm tra|soát)\b/i, score: 4 },
      { type: 'command', regex: /\bgit diff\b|\bgh pr\b|\bdiff\b/i, score: 3 },
    ],
  },
  {
    id: 'debugging-toolkit',
    path: '.claude/skills/debugging-toolkit/SKILL.md',
    order: 2,
    signals: [
      { type: 'prompt', regex: /\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix)\b/i, score: 4 },
      { type: 'command', regex: /\btriage\.mjs\b|\bquery-index\.mjs\b|\bbuild-index\.mjs\b|\brefresh-index\.mjs\b/i, score: 4 },
      { type: 'file', regex: /\b(error|bug|debug)\b/i, score: 2 },
    ],
  },
  {
    id: 'testing-quality',
    path: '.claude/skills/testing-quality/SKILL.md',
    order: 3,
    signals: [
      { type: 'prompt', regex: /\b(test|spec|coverage|mock|fixture|assert|vitest|jest|playwright)\b/i, score: 4 },
      { type: 'command', regex: /\b(test|vitest|jest|playwright|cypress)\b/i, score: 4 },
      { type: 'file', regex: /\btest[s]?\/|\.test\.|\.spec\./i, score: 3 },
    ],
  },
  {
    id: 'docs-quality',
    path: '.claude/skills/docs-quality/SKILL.md',
    order: 4,
    signals: [
      { type: 'prompt', regex: /\b(docs|documentation|readme|changelog|handoff|worklog|memory|code map)\b/i, score: 4 },
      { type: 'file', regex: /\bdocs\/|readme\.md$|project\.md$|memory\.md$|worklog\.md$|code_map\.md$/i, score: 4 },
    ],
  },
  {
    id: 'repo-maintenance',
    path: '.claude/skills/repo-maintenance/SKILL.md',
    order: 5,
    signals: [
      { type: 'prompt', regex: /\b(stale|refresh|cleanup|reinstall|maintenance|workspace drift|index freshness|out of date)\b/i, score: 4 },
      { type: 'command', regex: /\bukit install\b|\brefresh-index\.mjs\b|\bbuild-index\.mjs\b/i, score: 3 },
      { type: 'file', regex: /\.claude\/|\.codex\/|\.antigravity\//i, score: 1 },
    ],
  },
];

async function selectActiveSkills({ rootDir, promptText, commandText, targetFile }) {
  const eventText = `${promptText}\n${commandText}\n${targetFile || ''}`.toLowerCase();
  const scoredEntries = ROUTE_CATALOG
    .map((entry) => scoreSkillRouteEntry(entry, eventText))
    .filter((entry) => entry.score > 0)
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

function scoreSkillRouteEntry(entry, eventText) {
  let score = 0;
  const reasons = [];

  for (const signal of entry.signals) {
    if (!signal.regex.test(eventText)) continue;
    score += signal.score;
    reasons.push(signal.type);
  }

  return {
    id: entry.id,
    path: entry.path,
    reasons: [...new Set(reasons)],
    score,
    order: entry.order,
  };
}

async function deriveVerificationPlan({
  rootDir = process.cwd(),
  intent = '',
  targetFile = null,
  taskType = null,
  contextResult = null,
  skillIds = [],
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const context = contextResult ?? await resolveContext({
    rootDir: absoluteRoot,
    intent,
    targetFile,
    taskType,
  });

  const pkg = await readPackageJson(absoluteRoot);
  const scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const packageManager = await detectPackageManager(absoluteRoot, pkg);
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
      helperCommand: verificationRecommendation?.helperCommand ?? null,
      followUpCommands: [...primaryCommands, ...fallbackCommands],
    };
  }

  if (policy?.shouldAutoRunPrimaryCommands && primaryCommands.length > 0) {
    return {
      type: 'run-primary-verification',
      command: primaryCommands[0],
      reason: 'Targeted related verification is available from indexed context.',
      followUpCommands: fallbackCommands,
      helperCommand: verificationRecommendation?.helperCommand ?? null,
    };
  }

  if (policy?.shouldAutoRunFallbacks && fallbackCommands.length > 0) {
    return {
      type: 'run-fallback-verification',
      command: fallbackCommands[0],
      reason: 'No primary verification command was auto-runnable, but routed fallbacks are allowed.',
      followUpCommands: fallbackCommands.slice(1),
      helperCommand: verificationRecommendation?.helperCommand ?? null,
    };
  }

  if (contextRecommendation?.command) {
    return {
      type: 'pull-indexed-context',
      command: contextRecommendation.command,
      reason: 'Resolve the minimal indexed file bundle before widening reads.',
      helperCommand: verificationRecommendation?.helperCommand ?? null,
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

function buildRouteSummary({
  activeSkills = [],
  routingContext = {},
  contextRecommendation = null,
  verificationRecommendation = null,
} = {}) {
  const nextAction = deriveNextAction({
    activeSkills,
    contextRecommendation,
    verificationRecommendation,
  });
  const preview = contextRecommendation?.preview ?? {};
  const skillIds = summarizeCompactList(activeSkills.map((item) => item.id), 2);
  const skillPaths = summarizeCompactList(activeSkills.map((item) => item.path), 2);
  const primaryTargets = summarizeCompactList(preview.primaryTargets ?? [], 2);
  const relatedTests = summarizeCompactList(preview.relatedTests ?? [], 2);
  const styleFiles = summarizeCompactList(preview.styleFiles ?? [], 1);
  const primaryCommands = unique(verificationRecommendation?.commands ?? []);
  const fallbackCommands = unique(verificationRecommendation?.fallbackCommands ?? []);
  const preferredOrder = unique(
    verificationRecommendation?.executionPolicy?.preferredOrder
      ?? [...primaryCommands, ...fallbackCommands],
  );
  const verificationMode = verificationRecommendation?.mode ?? null;
  const policyMode = verificationRecommendation?.executionPolicy?.policyMode ?? null;
  const helperHint = nextAction?.command
    ? null
    : compactHelperHint(
        nextAction?.type === 'pull-indexed-context'
          ? contextRecommendation?.command
          : verificationRecommendation?.helperCommand,
      );
  const line = [
    routingContext.taskType ? `task=${routingContext.taskType}` : null,
    formatCompactSegment('targets', primaryTargets),
    formatCompactSegment('tests', relatedTests),
    formatCompactSegment('styles', styleFiles),
    policyMode ? `policy=${policyMode}` : null,
    nextAction?.command
      ? `next=${nextAction.command}`
      : nextAction?.type
        ? `next=${nextAction.type}`
        : null,
    helperHint ? `helper=${helperHint}` : null,
  ].filter(Boolean).join(' | ');

  return {
    skillIds: skillIds.items,
    skillIdsTotal: skillIds.total,
    skillPaths: skillPaths.items,
    skillPathsTotal: skillPaths.total,
    taskType: routingContext.taskType ?? null,
    primaryTargets: primaryTargets.items,
    primaryTargetsTotal: primaryTargets.total,
    relatedTests: relatedTests.items,
    relatedTestsTotal: relatedTests.total,
    styleFiles: styleFiles.items,
    styleFilesTotal: styleFiles.total,
    primaryCommands,
    fallbackCommands,
    preferredOrder,
    verificationMode,
    policyMode,
    nextActionType: nextAction?.type ?? null,
    nextActionCommand: nextAction?.command ?? null,
    helperHint,
    line: line || 'task=unknown',
    nextAction,
  };
}

function deriveExecutionPolicy({
  taskType = 'simple',
  mode = 'minimal',
  commands = [],
  fallbackCommands = [],
  reasons = [],
  context = {},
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
  const requiresHumanConfirmationForBroadOrRisky = risky && broadOnlyPrimary;
  const shouldAutoRunPrimaryCommands = hasPrimaryCommands && !docsOnly && !requiresHumanConfirmationForBroadOrRisky;
  const shouldEscalateToFallbacks = !docsOnly && fallbackCommands.length > 0 && (risky || sharedScope);
  const shouldAutoRunFallbacks = shouldEscalateToFallbacks && !requiresHumanConfirmationForBroadOrRisky;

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

function inferTaskType({ promptText, commandText, selectedIds }) {
  const lower = `${promptText}\n${commandText}`.toLowerCase();
  if (
    selectedIds.includes('discover-security')
    || selectedIds.includes('repo-maintenance')
    || /\b(auth|security|token|permission|secret|migration|uninstall|delete all|drop table|race|flaky|timeout)\b/.test(lower)
  ) {
    return 'non-trivial';
  }
  if (/\b(typo|label|text|rename|color|spacing|toggle|comment)\b/.test(lower)) {
    return 'trivial';
  }
  return 'simple';
}

function buildHelperCommand({ commandNamespace = '.claude', scriptName, intent = '', targetFile = null, taskType = null }) {
  const parts = ['node', `${commandNamespace}/ukit/index/${scriptName}`];
  if (intent) parts.push(JSON.stringify(intent));
  if (targetFile) parts.push('--target', JSON.stringify(targetFile));
  if (taskType) parts.push('--type', taskType);
  return parts.join(' ');
}

function isTestLikeFile(filePath) {
  return /\.(test|spec)\.[a-z0-9]+$/i.test(filePath)
    || /(^|\/)(tests?|specs?)\//i.test(filePath);
}

function summarizeCompactList(values, limit = 2) {
  const normalized = unique(values);
  return {
    items: normalized.slice(0, limit),
    total: normalized.length,
  };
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

async function detectPackageManager(rootDir, pkg = null) {
  const declared = String(pkg?.packageManager ?? '').toLowerCase();
  if (declared.startsWith('pnpm')) return 'pnpm';
  if (declared.startsWith('yarn')) return 'yarn';
  if (declared.startsWith('bun')) return 'bun';
  if (declared.startsWith('npm')) return 'npm';

  const checks = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
    ['package-lock.json', 'npm'],
  ];

  for (const [lockFile, pm] of checks) {
    try {
      await fs.access(path.join(rootDir, lockFile));
      return pm;
    } catch {
      // continue
    }
  }

  return 'npm';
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
    return trimmed.replaceAll('\\', '/');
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

function isFlagOrValue(argv, index) {
  const arg = argv[index];
  if (!arg.startsWith('--')) {
    const prev = argv[index - 1];
    return Boolean(prev && ['--root', '--target', '--type', '--tool-command', '--last-prompt', '--adapter'].includes(prev));
  }
  return true;
}

function inferAdapterFromInvocation(invocationPath) {
  return invocationPath.includes('.codex/') ? 'codex' : 'claude';
}

function buildRouteRequestKey({
  commandNamespace = '.claude',
  indexGeneratedAtMs = null,
  activeSkills = [],
  routingContext = {},
} = {}) {
  return JSON.stringify({
    commandNamespace,
    indexGeneratedAtMs,
    skillIds: activeSkills.map((item) => item.id),
    skillPaths: activeSkills.map((item) => item.path),
    promptText: routingContext.promptText ?? '',
    lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText ?? '',
    commandText: routingContext.commandText ?? '',
    targetFile: routingContext.targetFile ?? '',
    contextIntent: routingContext.contextIntent ?? '',
    taskType: routingContext.taskType ?? '',
  });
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
  indexGeneratedAtMs = null,
}) {
  return {
    requestKey,
    indexGeneratedAtMs,
    fingerprint: JSON.stringify({
      skills: (route.activeSkills ?? []).map((item) => item.id),
      summary: route.routeSummary?.line || '',
      nextActionType: route.routeSummary?.nextActionType || route.nextAction?.type || '',
      nextActionCommand: route.routeSummary?.nextActionCommand || route.nextAction?.command || '',
    }),
    ts: Date.now(),
    source,
    activeSkills: compactActiveSkills(route.activeSkills ?? []),
    routingContext: compactRoutingContext(route.routingContext ?? {}),
    helpers: compactHelpers({
      contextRecommendation: route.contextRecommendation ?? null,
      verificationRecommendation: route.verificationRecommendation ?? null,
    }),
    nextAction: compactNextAction(route.nextAction ?? null),
    routeSummary: compactRouteSummary(route.routeSummary ?? null),
  };
}

function compactActiveSkills(activeSkills = []) {
  return activeSkills.map((item) => ({
    id: item.id,
    path: item.path,
  }));
}

function compactRoutingContext(routingContext = {}) {
  return {
    lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText ?? '',
    targetFile: routingContext.targetFile ?? null,
    contextIntent: routingContext.contextIntent ?? '',
    taskType: routingContext.taskType ?? null,
  };
}

function compactHelpers({
  contextRecommendation = null,
  verificationRecommendation = null,
} = {}) {
  return {
    contextCommand: contextRecommendation?.command ?? null,
    verificationHelperCommand: verificationRecommendation?.helperCommand ?? null,
  };
}

function compactNextAction(nextAction = null) {
  if (!nextAction) {
    return null;
  }

  return {
    type: nextAction.type ?? null,
    command: nextAction.command ?? null,
    helperCommand: nextAction.helperCommand ?? null,
  };
}

function compactRouteSummary(routeSummary = null) {
  if (!routeSummary) {
    return null;
  }

  return {
    line: routeSummary.line ?? 'task=unknown',
    skillPaths: unique(routeSummary.skillPaths ?? []).slice(0, 2),
    primaryTargets: unique(routeSummary.primaryTargets ?? []).slice(0, 2),
    relatedTests: unique(routeSummary.relatedTests ?? []).slice(0, 2),
    styleFiles: unique(routeSummary.styleFiles ?? []).slice(0, 1),
    primaryCommands: unique(routeSummary.primaryCommands ?? []).slice(0, 2),
    fallbackCommands: unique(routeSummary.fallbackCommands ?? []).slice(0, 3),
    preferredOrder: unique(routeSummary.preferredOrder ?? []).slice(0, 5),
    policyMode: routeSummary.policyMode ?? null,
    nextActionType: routeSummary.nextActionType ?? null,
    nextActionCommand: routeSummary.nextActionCommand ?? null,
    helperHint: routeSummary.helperHint ?? null,
  };
}

async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(value), 'utf8');
}

await main();
