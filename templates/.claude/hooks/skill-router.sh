#!/bin/bash
# Hook: route prompt/tool signals to the smallest useful installed skill set.
# Used from UserPromptSubmit and PreToolUse so end users do not need to name skills.

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
STATE_FILE="$PROJECT_ROOT/.claude/ukit/skill-router-state.json"

INPUT="$INPUT" PROJECT_ROOT="$PROJECT_ROOT" STATE_FILE="$STATE_FILE" node <<'NODE'
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

(async () => {
  function readJson(filePath, fallback = null) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return fallback;
    }
  }

  function ensureDir(filePath) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  function readIndexGeneratedAtMs(projectRoot) {
    const artifact = readJson(path.join(projectRoot, '.cache', 'index', 'files.json'), null);
    const generatedAtRaw = String(artifact?.generatedAt || '').trim();
    if (!generatedAtRaw) {
      return null;
    }

    const generatedAtMs = Date.parse(generatedAtRaw);
    return Number.isNaN(generatedAtMs) ? null : generatedAtMs;
  }

  function existsSkill(projectRoot, relativePath) {
    return fs.existsSync(path.join(projectRoot, relativePath));
  }

  function scoreSkillRouteEntry(entry, eventText) {
    let score = 0;
    const reasons = [];

    for (const signal of entry.signals) {
      signal.regex.lastIndex = 0;
      if (!signal.regex.test(eventText)) continue;
      score += signal.score;
      reasons.push(signal.type);
    }

    return {
      id: entry.id,
      path: entry.path,
      score,
      order: entry.order,
      reasons: [...new Set(reasons)],
    };
  }

  function extractPrompt(payload) {
    const candidates = [
      payload.prompt,
      payload.user_prompt,
      payload.text,
      payload.message,
      payload.input,
    ];
    return candidates.find((value) => typeof value === 'string' && value.trim()) || '';
  }

  function normalizeRelativeFile(projectRoot, rawFilePath) {
    if (typeof rawFilePath !== 'string' || !rawFilePath.trim()) {
      return null;
    }

    const trimmed = rawFilePath.trim();
    if (path.isAbsolute(trimmed)) {
      const relative = path.relative(projectRoot, trimmed);
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
        return relative.replaceAll('\\', '/');
      }
      return trimmed.replaceAll('\\', '/');
    }

    return trimmed.replace(/^\.\/+/, '').replaceAll('\\', '/');
  }

  function buildRouteRequestKey({
    commandNamespace = '.claude',
    indexGeneratedAtMs = null,
    activeSkills = [],
    routingContext = {},
  }) {
    return JSON.stringify({
      commandNamespace,
      indexGeneratedAtMs,
      skillIds: activeSkills.map((item) => item.id),
      skillPaths: activeSkills.map((item) => item.path),
      promptText: routingContext.promptText || '',
      lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText || '',
      commandText: routingContext.commandText || '',
      targetFile: routingContext.targetFile || '',
      contextIntent: routingContext.contextIntent || '',
      taskType: routingContext.taskType || '',
    });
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

  function buildContextCommand({ intent, targetFile, taskType }) {
    const parts = ['node .claude/ukit/index/resolve-context.mjs'];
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

  function buildVerificationHelperCommand({ intent, targetFile, taskType }) {
    const parts = ['node .claude/ukit/index/verify-context.mjs'];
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

  async function buildContextRecommendation({ projectRoot, intent, targetFile, taskType }) {
    if (!intent && !targetFile) {
      return null;
    }

    const recommendation = {
      command: buildContextCommand({ intent, targetFile, taskType }),
      preview: null,
    };

    const indexCorePath = path.join(projectRoot, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs');
    if (!fs.existsSync(indexCorePath)) {
      return recommendation;
    }

    try {
      const mod = await import(pathToFileURL(indexCorePath).href);
      if (typeof mod.resolveContext !== 'function') {
        return recommendation;
      }

      const result = await mod.resolveContext({
        rootDir: projectRoot,
        intent,
        targetFile,
        taskType,
      });

      recommendation.preview = {
        taskType: result.taskType,
        primaryTargets: result.primaryTargets ?? [],
        analogFiles: result.analogFiles ?? [],
        sharedAbstractions: result.sharedAbstractions ?? [],
        relatedTests: result.relatedTests ?? [],
        styleFiles: result.styleFiles ?? [],
      };
      return recommendation;
    } catch {
      return recommendation;
    }
  }

  function readProjectPackage(projectRoot) {
    return readJson(path.join(projectRoot, 'package.json'), null);
  }

  function detectPackageManager(projectRoot, pkg) {
    const declared = typeof pkg?.packageManager === 'string'
      ? pkg.packageManager.split('@')[0]
      : null;
    if (declared && ['npm', 'yarn', 'pnpm', 'bun'].includes(declared)) {
      return declared;
    }

    if (fs.existsSync(path.join(projectRoot, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(projectRoot, 'yarn.lock'))) return 'yarn';
    if (fs.existsSync(path.join(projectRoot, 'bun.lockb')) || fs.existsSync(path.join(projectRoot, 'bun.lock'))) return 'bun';
    return 'npm';
  }

  function buildScriptCommand(packageManager, scriptName, args = []) {
    const safeArgs = args.filter(Boolean);

    if (packageManager === 'npm') {
      if (scriptName === 'test') {
        return ['npm', 'test', safeArgs.length > 0 ? '--' : '', ...safeArgs]
          .filter(Boolean)
          .join(' ');
      }

      return ['npm', 'run', scriptName, safeArgs.length > 0 ? '--' : '', ...safeArgs]
        .filter(Boolean)
        .join(' ');
    }

    return [packageManager, scriptName, ...safeArgs].join(' ');
  }

  function buildVerificationRecommendation({
    projectRoot,
    selectedIds,
    contextRecommendation,
    contextIntent,
    targetFile,
    taskType,
  }) {
    const pkg = readProjectPackage(projectRoot) || {};
    const scripts = typeof pkg.scripts === 'object' && pkg.scripts ? pkg.scripts : {};
    const packageManager = detectPackageManager(projectRoot, pkg);
    const preview = contextRecommendation?.preview || {};
    const relatedTests = [...new Set([
      ...(Array.isArray(preview.relatedTests) ? preview.relatedTests : []),
      ...(targetFile && /\.(test|spec)\./.test(targetFile) ? [targetFile] : []),
    ])];
    const primaryTargets = [...new Set([
      ...(Array.isArray(preview.primaryTargets) ? preview.primaryTargets : []),
      ...(targetFile ? [targetFile] : []),
    ])];
    const commands = [];
    const fallbackCommands = [];
    const reasons = [];
    const notes = [];
    const docsOnly = primaryTargets.length > 0
      && primaryTargets.every((filePath) => /^docs\//.test(filePath))
      && selectedIds.every((id) => id === 'docs-quality');
    const highRisk = taskType === 'non-trivial'
      || selectedIds.some((id) => id === 'discover-security' || id === 'repo-maintenance');

    let mode = 'minimal';

    if (docsOnly) {
      mode = 'docs-only';
      reasons.push('docsOnly');
      if (scripts.lint) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
      }
      notes.push('Docs-focused change: prefer docs syntax/format checks if available; broad test runs are not the default.');
      const commandList = [...new Set(commands)];
      const fallbackList = [...new Set(fallbackCommands.filter((command) => !commandList.includes(command)))];
      const reasonList = [...new Set(reasons)];
      return {
        packageManager,
        mode,
        helperCommand: buildVerificationHelperCommand({ intent: contextIntent, targetFile, taskType }),
        commands: commandList,
        fallbackCommands: fallbackList,
        reasons: reasonList,
        notes,
        relatedTests,
        primaryTargets,
        executionPolicy: deriveExecutionPolicy({
          taskType: preview.taskType || taskType,
          mode,
          commands: commandList,
          fallbackCommands: fallbackList,
          reasons: reasonList,
          context: {
            primaryTargets,
            sharedAbstractions: Array.isArray(preview.sharedAbstractions) ? preview.sharedAbstractions : [],
            relatedTests,
          },
        }),
      };
    }

    if (relatedTests.length > 0) {
      mode = 'targeted-tests-first';
      reasons.push('relatedTests');
      if (scripts.test) {
        commands.push(buildScriptCommand(packageManager, 'test', relatedTests.slice(0, 2)));
      } else {
        notes.push(`Run the most relevant related tests first: ${relatedTests.slice(0, 2).join(', ')}`);
      }
    }

    if (highRisk) {
      reasons.push('riskySkillOrTask');
      if (scripts.test) {
        const broaderTest = buildScriptCommand(packageManager, 'test');
        if (!commands.includes(broaderTest)) {
          fallbackCommands.push(broaderTest);
        }
      }
    }

    if (selectedIds.some((id) => ['debugging-toolkit', 'testing-quality', 'code-review', 'discover-security', 'repo-maintenance'].includes(id))) {
      if (scripts.lint) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
      }
      if (scripts.typecheck) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'typecheck'));
      }
    }

    if (commands.length === 0 && scripts.test && (highRisk || selectedIds.some((id) => ['testing-quality', 'code-review'].includes(id)))) {
      mode = highRisk ? 'broader-verification' : 'default-test-first';
      reasons.push(highRisk ? 'highRiskFallback' : 'defaultTestScript');
      commands.push(buildScriptCommand(packageManager, 'test'));
    }

    if (commands.length === 0 && fallbackCommands.length === 0) {
      notes.push('Match verification effort to scope; no project test/lint/typecheck scripts were detected.');
    }

    const commandList = [...new Set(commands)];
    const fallbackList = [...new Set(fallbackCommands.filter((command) => !commandList.includes(command)))];
    const reasonList = [...new Set(reasons)];

    return {
      packageManager,
      mode,
      helperCommand: buildVerificationHelperCommand({ intent: contextIntent, targetFile, taskType }),
      commands: commandList,
      fallbackCommands: fallbackList,
      reasons: reasonList,
      notes: [...new Set(notes)],
      relatedTests,
      primaryTargets,
      executionPolicy: deriveExecutionPolicy({
        taskType: preview.taskType || taskType,
        mode,
        commands: commandList,
        fallbackCommands: fallbackList,
        reasons: reasonList,
        context: {
          primaryTargets,
          sharedAbstractions: Array.isArray(preview.sharedAbstractions) ? preview.sharedAbstractions : [],
          relatedTests,
        },
      }),
    };
  }

  function deriveExecutionPolicy({
    taskType = 'simple',
    mode = 'minimal',
    commands = [],
    fallbackCommands = [],
    reasons = [],
    context = {},
  }) {
    const relatedTests = Array.isArray(context.relatedTests) ? context.relatedTests : [];
    const sharedAbstractions = Array.isArray(context.sharedAbstractions) ? context.sharedAbstractions : [];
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
      reasons: [...new Set([
        ...reasons,
        sharedScope ? 'sharedScope' : null,
        noRelatedTests ? 'noRelatedTests' : null,
      ].filter(Boolean))],
    };
  }

  function deriveNextAction({
    activeSkills = [],
    contextRecommendation = null,
    verificationRecommendation = null,
  }) {
    const policy = verificationRecommendation?.executionPolicy || null;
    const primaryCommands = Array.isArray(verificationRecommendation?.commands) ? verificationRecommendation.commands : [];
    const fallbackCommands = Array.isArray(verificationRecommendation?.fallbackCommands) ? verificationRecommendation.fallbackCommands : [];

    if (policy?.requiresHumanConfirmationForBroadOrRisky) {
      return {
        type: 'ask-user-confirmation',
        reason: 'Ask before broad verification because index evidence could not localize a safe targeted lane.',
        helperCommand: verificationRecommendation?.helperCommand || null,
        followUpCommands: [...primaryCommands, ...fallbackCommands],
      };
    }

    if (policy?.shouldAutoRunPrimaryCommands && primaryCommands.length > 0) {
      return {
        type: 'run-primary-verification',
        command: primaryCommands[0],
        reason: 'Targeted related verification is available from indexed context.',
        helperCommand: verificationRecommendation?.helperCommand || null,
        followUpCommands: fallbackCommands,
      };
    }

    if (policy?.shouldAutoRunFallbacks && fallbackCommands.length > 0) {
      return {
        type: 'run-fallback-verification',
        command: fallbackCommands[0],
        reason: 'No primary verification command was auto-runnable, but routed fallbacks are allowed.',
        helperCommand: verificationRecommendation?.helperCommand || null,
        followUpCommands: fallbackCommands.slice(1),
      };
    }

    if (contextRecommendation?.command) {
      return {
        type: 'pull-indexed-context',
        command: contextRecommendation.command,
        reason: 'Resolve the minimal indexed file bundle before widening reads.',
        helperCommand: verificationRecommendation?.helperCommand || null,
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
  }) {
    const nextAction = deriveNextAction({
      activeSkills,
      contextRecommendation,
      verificationRecommendation,
    });
    const preview = contextRecommendation?.preview || {};
    const skillIds = summarizeCompactList(activeSkills.map((item) => item.id), 2);
    const skillPaths = summarizeCompactList(activeSkills.map((item) => item.path), 2);
    const primaryTargets = summarizeCompactList(Array.isArray(preview.primaryTargets) ? preview.primaryTargets : [], 2);
    const relatedTests = summarizeCompactList(Array.isArray(preview.relatedTests) ? preview.relatedTests : [], 2);
    const styleFiles = summarizeCompactList(Array.isArray(preview.styleFiles) ? preview.styleFiles : [], 1);
    const primaryCommands = [...new Set(Array.isArray(verificationRecommendation?.commands) ? verificationRecommendation.commands.filter(Boolean) : [])];
    const fallbackCommands = [...new Set(Array.isArray(verificationRecommendation?.fallbackCommands) ? verificationRecommendation.fallbackCommands.filter(Boolean) : [])];
    const preferredOrder = [...new Set(
      Array.isArray(verificationRecommendation?.executionPolicy?.preferredOrder)
        ? verificationRecommendation.executionPolicy.preferredOrder.filter(Boolean)
        : [...primaryCommands, ...fallbackCommands]
    )];
    const verificationMode = verificationRecommendation?.mode || null;
    const policyMode = verificationRecommendation?.executionPolicy?.policyMode || null;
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
      taskType: routingContext.taskType || null,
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
      nextActionType: nextAction?.type || null,
      nextActionCommand: nextAction?.command || null,
      helperHint,
      line: line || 'task=unknown',
      nextAction,
    };
  }

  function summarizeCompactList(values, limit = 2) {
    const normalized = [...new Set((values || []).filter(Boolean))];
    return {
      items: normalized.slice(0, limit),
      total: normalized.length,
    };
  }

  function formatCompactSegment(label, summary) {
    const items = summary?.items || [];
    if (items.length === 0) {
      return null;
    }

    const extraCount = Math.max((summary?.total || items.length) - items.length, 0);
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

    const scriptName = scriptMatch[1].split('/').pop() || scriptMatch[1];
    const rest = scriptMatch[2] || '';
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
    return String(value || '').replace(/^['"]|['"]$/g, '');
  }

  function compactActiveSkills(activeSkills = []) {
    return activeSkills.map((item) => ({
      id: item.id,
      path: item.path,
    }));
  }

  function compactRoutingContext(routingContext = {}) {
    return {
      lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText || '',
      targetFile: routingContext.targetFile || null,
      contextIntent: routingContext.contextIntent || '',
      taskType: routingContext.taskType || null,
    };
  }

  function compactHelpers({
    contextRecommendation = null,
    verificationRecommendation = null,
  } = {}) {
    return {
      contextCommand: contextRecommendation?.command || null,
      verificationHelperCommand: verificationRecommendation?.helperCommand || null,
    };
  }

  function compactNextAction(nextAction = null) {
    if (!nextAction) {
      return null;
    }

    return {
      type: nextAction.type || null,
      command: nextAction.command || null,
      helperCommand: nextAction.helperCommand || null,
    };
  }

  function compactRouteSummary(routeSummary = null) {
    if (!routeSummary) {
      return null;
    }

    return {
      line: routeSummary.line || 'task=unknown',
      skillPaths: [...new Set((routeSummary.skillPaths || []).filter(Boolean))].slice(0, 2),
      primaryTargets: [...new Set((routeSummary.primaryTargets || []).filter(Boolean))].slice(0, 2),
      relatedTests: [...new Set((routeSummary.relatedTests || []).filter(Boolean))].slice(0, 2),
      styleFiles: [...new Set((routeSummary.styleFiles || []).filter(Boolean))].slice(0, 1),
      primaryCommands: [...new Set((routeSummary.primaryCommands || []).filter(Boolean))].slice(0, 2),
      fallbackCommands: [...new Set((routeSummary.fallbackCommands || []).filter(Boolean))].slice(0, 3),
      preferredOrder: [...new Set((routeSummary.preferredOrder || []).filter(Boolean))].slice(0, 5),
      policyMode: routeSummary.policyMode || null,
      nextActionType: routeSummary.nextActionType || null,
      nextActionCommand: routeSummary.nextActionCommand || null,
      helperHint: routeSummary.helperHint || null,
    };
  }

  const rawInput = process.env.INPUT || '';
  const projectRoot = process.env.PROJECT_ROOT || process.cwd();
  const statePath = process.env.STATE_FILE || path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
  const routeCachePath = path.join(projectRoot, '.claude', 'ukit', 'route-cache.json');
  const cacheUtilsPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'cache-utils.mjs');
  const previous = readJson(statePath, {});

  let payload = {};
  try {
    payload = JSON.parse(rawInput || '{}');
  } catch {
    payload = {};
  }

  const promptText = extractPrompt(payload);
  const commandText = payload.tool_input?.command || payload.command || '';
  const filePath = normalizeRelativeFile(projectRoot, payload.tool_input?.file_path || payload.file_path || '');
  const eventText = `${promptText}\n${commandText}\n${filePath || ''}`.toLowerCase();

  const catalog = [
    {
      id: 'discover-security',
      path: '.claude/skills/discover-security/SKILL.md',
      order: 0,
      signals: [
        { type: 'prompt', regex: /\b(auth|authorization|permission|secret|token|security|validation|sanitize|injection|xss|csrf)\b/g, score: 4 },
        { type: 'command', regex: /\b(audit|npm audit|pnpm audit|yarn audit)\b/g, score: 3 },
        { type: 'file', regex: /\b(auth|security|secret|token|permission|credential|session)\b/g, score: 3 },
      ],
    },
    {
      id: 'code-review',
      path: '.claude/skills/code-review/SKILL.md',
      order: 1,
      signals: [
        { type: 'prompt', regex: /\b(review|audit|regression|diff|pr feedback|code review|kiểm tra|soát)\b/g, score: 4 },
        { type: 'command', regex: /\bgit diff\b|\bgh pr\b|\bdiff\b/g, score: 3 },
      ],
    },
    {
      id: 'debugging-toolkit',
      path: '.claude/skills/debugging-toolkit/SKILL.md',
      order: 2,
      signals: [
        { type: 'prompt', regex: /\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix)\b/g, score: 4 },
        { type: 'command', regex: /\btriage\.mjs\b|\bquery-index\.mjs\b|\bbuild-index\.mjs\b|\brefresh-index\.mjs\b/g, score: 4 },
        { type: 'file', regex: /\b(error|bug|debug)\b/g, score: 2 },
      ],
    },
    {
      id: 'testing-quality',
      path: '.claude/skills/testing-quality/SKILL.md',
      order: 3,
      signals: [
        { type: 'prompt', regex: /\b(test|spec|coverage|mock|fixture|assert|vitest|jest|playwright)\b/g, score: 4 },
        { type: 'command', regex: /\b(test|vitest|jest|playwright|cypress)\b/g, score: 4 },
        { type: 'file', regex: /\btest[s]?\/|\.test\.|\.spec\./g, score: 3 },
      ],
    },
    {
      id: 'docs-quality',
      path: '.claude/skills/docs-quality/SKILL.md',
      order: 4,
      signals: [
        { type: 'prompt', regex: /\b(docs|documentation|readme|changelog|handoff|worklog|memory|code map)\b/g, score: 4 },
        { type: 'file', regex: /\bdocs\/|readme\.md$|project\.md$|memory\.md$|worklog\.md$|code_map\.md$/g, score: 4 },
      ],
    },
    {
      id: 'repo-maintenance',
      path: '.claude/skills/repo-maintenance/SKILL.md',
      order: 5,
      signals: [
        { type: 'prompt', regex: /\b(stale|refresh|cleanup|reinstall|maintenance|workspace drift|index freshness|out of date)\b/g, score: 4 },
        { type: 'command', regex: /\bukit install\b|\brefresh-index\.mjs\b|\bbuild-index\.mjs\b/g, score: 3 },
        { type: 'file', regex: /\.claude\/|\.codex\/|\.antigravity\//g, score: 1 },
      ],
    },
  ];

  const active = catalog
    .map((entry) => scoreSkillRouteEntry(entry, eventText))
    .filter((entry) => entry.score > 0 && existsSkill(projectRoot, entry.path));

  if (active.length === 0) {
    process.exit(0);
  }

  active.sort((a, b) => b.score - a.score || a.order - b.order);
  const selected = active.slice(0, 2);
  const selectedIds = selected.map((entry) => entry.id);
  const contextIntent = deriveContextIntent({
    promptText,
    commandText,
    targetFile: filePath,
    selectedIds,
  });
  const taskType = inferTaskType({
    promptText,
    commandText,
    selectedIds,
  });
  const lastExplicitUserPromptText = promptText.trim()
    || previous?.routingContext?.lastExplicitUserPromptText
    || '';
  const routingContext = {
    promptText,
    lastExplicitUserPromptText,
    commandText,
    targetFile: filePath,
    contextIntent,
    taskType,
  };
  const now = Date.now();
  const debounceMs = 10 * 60 * 1000;
  const previousTs = Number(previous?.ts || 0);
  const indexGeneratedAtMs = readIndexGeneratedAtMs(projectRoot);
  const requestKey = buildRouteRequestKey({
    commandNamespace: '.claude',
    indexGeneratedAtMs,
    activeSkills: selected,
    routingContext,
  });
  let cacheUtils = null;
  if (fs.existsSync(cacheUtilsPath)) {
    try {
      cacheUtils = await import(pathToFileURL(cacheUtilsPath).href);
    } catch {
      cacheUtils = null;
    }
  }

  if (
    previous?.requestKey === requestKey
    && previous?.routeSummary
    && now - previousTs < debounceMs
  ) {
    process.exit(0);
  }

  const cachedRouteState = typeof cacheUtils?.readRecentCacheEntry === 'function'
    ? await cacheUtils.readRecentCacheEntry(routeCachePath, requestKey, {
        maxEntries: cacheUtils.DEFAULT_RECENT_CACHE_MAX_ENTRIES,
        touch: true,
      })
    : null;
  if (
    cachedRouteState?.requestKey === requestKey
    && cachedRouteState?.routeSummary
    && Array.isArray(cachedRouteState?.activeSkills)
  ) {
    const reusedState = {
      ...cachedRouteState,
      source: 'skill-router',
      ts: now,
      requestKey,
      indexGeneratedAtMs,
    };

    if (previous?.fingerprint === reusedState.fingerprint && now - previousTs < debounceMs) {
      process.exit(0);
    }

    ensureDir(statePath);
    fs.writeFileSync(statePath, JSON.stringify(reusedState));
    if (typeof cacheUtils?.writeRecentCacheEntry === 'function') {
      await cacheUtils.writeRecentCacheEntry(routeCachePath, reusedState, {
        maxEntries: cacheUtils.DEFAULT_RECENT_CACHE_MAX_ENTRIES,
      });
    }

    process.stdout.write(`[ukit-skill-router] Read skills: ${(reusedState.activeSkills || []).map((entry) => entry.path).join(', ')}\n`);
    process.stdout.write(`[ukit-skill-router] Route: ${reusedState.routeSummary?.line || 'task=unknown'}\n`);
    process.exit(0);
  }

  const contextRecommendation = await buildContextRecommendation({
    projectRoot,
    intent: contextIntent,
    targetFile: filePath,
    taskType,
  });
  const verificationRecommendation = buildVerificationRecommendation({
    projectRoot,
    selectedIds,
    contextRecommendation,
    contextIntent,
    targetFile: filePath,
    taskType,
  });
  const routeSummary = buildRouteSummary({
    activeSkills: selected,
    routingContext,
    contextRecommendation,
    verificationRecommendation,
  });
  const nextAction = routeSummary.nextAction;

  const fingerprint = JSON.stringify({
    skills: selected.map((entry) => entry.id),
    summary: routeSummary.line,
    nextActionType: routeSummary.nextActionType || '',
    nextActionCommand: routeSummary.nextActionCommand || '',
  });

  if (previous?.fingerprint === fingerprint && now - previousTs < debounceMs) {
    process.exit(0);
  }

  ensureDir(statePath);
  const sharedState = {
    requestKey,
    indexGeneratedAtMs,
    fingerprint,
    ts: now,
    source: 'skill-router',
    activeSkills: compactActiveSkills(selected),
    routingContext: compactRoutingContext(routingContext),
    helpers: compactHelpers({
      contextRecommendation,
      verificationRecommendation,
    }),
    nextAction: compactNextAction(nextAction),
    routeSummary: compactRouteSummary(routeSummary),
  };
  fs.writeFileSync(statePath, JSON.stringify(sharedState));
  if (typeof cacheUtils?.writeRecentCacheEntry === 'function') {
    await cacheUtils.writeRecentCacheEntry(routeCachePath, sharedState, {
      maxEntries: cacheUtils.DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  process.stdout.write(`[ukit-skill-router] Read skills: ${selected.map((entry) => entry.path).join(', ')}\n`);
  process.stdout.write(`[ukit-skill-router] Route: ${routeSummary.line}\n`);
})().catch(() => {
  process.exit(0);
});
NODE

exit 0
