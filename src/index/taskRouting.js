import fs from 'node:fs/promises';
import path from 'node:path';

import { resolveContext } from './resolveContext.js';
import { deriveVerificationPlan } from './verificationPlan.js';

const MAX_ACTIVE_ROUTE_SKILLS = 2;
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

export async function deriveTaskRoute({
  rootDir = process.cwd(),
  promptText = '',
  commandText = '',
  targetFile = null,
  taskType = null,
  lastExplicitUserPromptText = '',
  commandNamespace = '.claude',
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
  const contextResult = contextIntent || normalizedTarget
    ? await resolveContext({
        rootDir: absoluteRoot,
        intent: contextIntent,
        targetFile: normalizedTarget,
        taskType: inferredTaskType,
      })
    : null;
  const enrichedContextResult = expandRouteContext(contextResult);

  const contextRecommendation = buildContextRecommendation({
    commandNamespace,
    contextIntent,
    targetFile: normalizedTarget,
    taskType: inferredTaskType,
    contextResult: enrichedContextResult,
  });
  const verificationPlan = await deriveVerificationPlan({
    rootDir: absoluteRoot,
    intent: contextIntent,
    targetFile: normalizedTarget,
    taskType: inferredTaskType,
    contextResult: enrichedContextResult,
    skillIds: selectedIds,
  });

  const verificationRecommendation = {
    ...verificationPlan,
    helperCommand: buildHelperCommand({
      commandNamespace,
      scriptName: 'verify-context.mjs',
      intent: contextIntent,
      targetFile: normalizedTarget,
      taskType: inferredTaskType,
    }),
  };
  const routeSummary = buildRouteSummary({
    activeSkills,
    routingContext: {
      promptText: normalizedPrompt,
      lastExplicitUserPromptText: preservedPrompt,
      commandText: normalizedCommand,
      targetFile: normalizedTarget,
      contextIntent,
      taskType: inferredTaskType,
    },
    contextRecommendation,
    verificationRecommendation,
  });

  return {
    activeSkills,
    routingContext: {
      promptText: normalizedPrompt,
      lastExplicitUserPromptText: preservedPrompt,
      commandText: normalizedCommand,
      targetFile: normalizedTarget,
      contextIntent,
      taskType: inferredTaskType,
    },
    contextRecommendation,
    verificationRecommendation,
    nextAction: routeSummary.nextAction,
    routeSummary,
  };
}

export function buildRouteSummary({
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
  const summaryLine = [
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
    line: summaryLine || 'task=unknown',
    nextAction,
  };
}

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
    if (!signal.regex.test(eventText)) {
      continue;
    }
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

function buildHelperCommand({
  commandNamespace = '.claude',
  scriptName,
  intent = '',
  targetFile = null,
  taskType = null,
}) {
  const parts = ['node', `${commandNamespace}/ukit/index/${scriptName}`];
  if (intent) {
    parts.push(JSON.stringify(intent));
  }
  if (targetFile) {
    parts.push('--target', JSON.stringify(targetFile));
  }
  if (taskType) {
    parts.push('--type', taskType);
  }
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
