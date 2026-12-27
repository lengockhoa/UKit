import { realpathSync } from 'node:fs';
import path from 'node:path';
import { queryCodeIndex } from './queryIndex.js';
import { inferRelatedTestsFromArtifacts, loadRelatedTestArtifacts } from './relatedTests.js';

const TASK_TYPE_BUDGETS = {
  trivial: { minFiles: 1, maxFiles: 2 },
  simple: { minFiles: 2, maxFiles: 5 },
  'shared-simple': { minFiles: 3, maxFiles: 8 },
  'non-trivial': { minFiles: 4, maxFiles: 8 },
};

const TRIVIAL_SIGNALS = ['typo', 'label', 'text', 'rename', 'color', 'spacing', 'toggle', 'config', 'comment'];
const RISKY_SIGNALS = [
  'auth', 'authentication', 'authorization', 'security', 'migration', 'uninstall',
  'password', 'token', 'permission', 'delete all', 'drop table', 'race', 'flaky',
  'flakiness', 'intermittent', 'timeout', 'deadlock', 'core', 'shared', 'runtime',
];
const EXPANSION_SIGNALS = [
  'similar',
  'same as',
  'like',
  'pattern',
  'clone',
  'analog',
  'follow',
  'example',
  'search',
  'find',
  'where',
  'which file',
  'across',
  'everywhere',
  'multiple',
  'project',
  'repo',
  'workspace',
  'all',
  'every',
];

// Signals must match whole words: bare `includes` let 'score' fire 'core',
// 'author' fire 'auth', 'context' fire 'text', and 'install ' fire 'all '.
// Common inflections (plural/past/-ing) still count — 'timeouts', 'migrations',
// 'deadlocked' — but 'authentication'/'authorization'/'flakiness' need explicit
// entries since their stems diverge from the base signal.
function escapeSignalRegExp(signal) {
  return signal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsSignalWord(lower, signals) {
  return signals.some((signal) => new RegExp(`\\b${escapeSignalRegExp(signal)}(?:s|es|ed|d|ing)?\\b`).test(lower));
}

// `./a/b.js`, an absolute path or Windows backslashes name the same file as the indexed repo-relative `a/b.js`; left as
// typed, the target matched no relations (no related tests) and could be listed twice. Outside the repo: unchanged.
function toRepoTargetPath(rootDir, targetFile) {
  const inside = (root, file) => {
    const relative = path.relative(root, file);
    return relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
      ? relative.split(path.sep).join('/')
      : null;
  };
  const root = path.resolve(rootDir);
  const absolute = path.resolve(root, String(targetFile));
  const direct = inside(root, absolute);
  if (direct) return direct;
  try {
    // The root or the path may be spelled through a symlink (macOS /tmp -> /private/tmp).
    return inside(realpathSync(root), path.join(realpathSync(path.dirname(absolute)), path.basename(absolute))) ?? targetFile;
  } catch {
    return targetFile;
  }
}

export async function resolveContext({
  rootDir = process.cwd(),
  intent = '',
  targetFile = null,
  taskType = null,
} = {}) {
  if (targetFile) targetFile = toRepoTargetPath(rootDir, targetFile);
  const classifiedType = taskType ?? classifyTask(intent);
  const budget = TASK_TYPE_BUDGETS[classifiedType] ?? TASK_TYPE_BUDGETS.simple;
  const queryWasUsed = shouldQueryIndex({ intent, targetFile, taskType: classifiedType });

  const result = {
    taskType: classifiedType,
    contextBudget: { ...budget, taskType: classifiedType },
    primaryTargets: [],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };

  // Step 1: Find primary targets
  if (targetFile) {
    addExplainedFile(result, 'primaryTargets', targetFile, 'explicit target');
  }

  if (queryWasUsed) {
    const queryResults = await queryCodeIndex({ rootDir, query: intent, limit: budget.maxFiles, contentLane: false });
    for (const qr of queryResults) {
      addExplainedFile(result, 'primaryTargets', qr.filePath, buildQueryReason(qr));
    }
  }

  if (result.primaryTargets.length === 0) {
    return result;
  }

  const { relationsArtifact, relationsMap } = await loadRelatedTestArtifacts({
    rootDir,
    analogsArtifact: { items: [] },
  });

  // Step 2: Get relations for primary targets to find shared abstractions
  for (const primary of result.primaryTargets) {
    const rels = relationsMap.get(primary) ?? {};

    // Related tests
    for (const testPath of Array.isArray(rels.tests) ? rels.tests : []) {
      addExplainedFile(result, 'relatedTests', testPath, `test linked to ${primary}`);
    }

    // `styles` is a relations field that can carry a truthy non-array after
    // hand-corruption (relations.styles: 42) — `?? []` does not fire on it.
    for (const stylePath of Array.isArray(rels.styles) ? rels.styles : []) {
      addExplainedFile(result, 'styleFiles', stylePath, `style imported by ${primary}`);
    }
  }

  const preferLocalizedDirectContext = shouldPreferLocalizedDirectTargetContext({
    result,
    taskType: classifiedType,
    targetFile,
    queryWasUsed,
  });

  if (!preferLocalizedDirectContext) {
    for (const primary of result.primaryTargets) {
      const rels = relationsMap.get(primary) ?? {};

      for (const absType of ['composables', 'utils', 'services']) {
        for (const absPath of rels[absType] ?? []) {
          if (result.primaryTargets.includes(absPath)) {
            continue;
          }
          addExplainedFile(result, 'sharedAbstractions', absPath, `related ${absType} used by ${primary}`);
        }
      }
    }

    const inferredTests = inferRelatedTestsFromArtifacts({
      candidateFiles: result.primaryTargets,
      analogsMap: new Map(),
      relationsMap,
      limit: budget.maxFiles,
    });

    for (const inferredTest of inferredTests) {
      addExplainedFile(result, 'relatedTests', inferredTest.filePath, inferredTest.reason);
    }
  }

  if (shouldLoadAnalogArtifacts({
    result,
    taskType: classifiedType,
    targetFile,
    maxFiles: budget.maxFiles,
    queryWasUsed,
    preferLocalizedDirectContext,
  })) {
    const { analogsMap } = await loadRelatedTestArtifacts({
      rootDir,
      relationsArtifact,
    });

    // Step 3: Find analog files for primary targets
    for (const primary of result.primaryTargets.slice(0, 2)) {
      const rawAnalogs = analogsMap.get(primary);
      const analogs = Array.isArray(rawAnalogs) ? rawAnalogs : [];
      for (const analog of analogs
        .filter((analogRow) => analogRow && typeof analogRow.filePath === 'string')
        .slice(0, 3)) {
        if (result.primaryTargets.includes(analog.filePath)) {
          continue;
        }
        addExplainedFile(
          result,
          'analogFiles',
          analog.filePath,
          `analog of ${primary}${analog.reason ? `; ${analog.reason}` : ''}`,
        );
      }
    }

    const inferredAnalogTests = inferRelatedTestsFromArtifacts({
      candidateFiles: result.primaryTargets,
      analogsMap,
      relationsMap,
      limit: budget.maxFiles,
    });

    for (const inferredTest of inferredAnalogTests) {
      addExplainedFile(result, 'relatedTests', inferredTest.filePath, inferredTest.reason);
    }
  }

  enforceContextBudget(result, budget.maxFiles);
  includeDirectTestTargets(result);

  return result;
}

export function classifyTask(intent) {
  const lower = intent.toLowerCase();

  // Check risky first (highest priority)
  if (containsSignalWord(lower, RISKY_SIGNALS)) {
    return 'non-trivial';
  }

  // Check trivial
  if (containsSignalWord(lower, TRIVIAL_SIGNALS)) {
    // But if intent also mentions multiple files or broad scope, upgrade
    if (/\ball\b/.test(lower) || /\bevery\b/.test(lower) || /\bmultiple\b/.test(lower)) {
      return 'simple';
    }
    return 'trivial';
  }

  // Default to simple
  return 'simple';
}

function shouldQueryIndex({
  intent = '',
  targetFile = null,
  taskType = 'simple',
} = {}) {
  const normalizedIntent = String(intent || '').trim().toLowerCase();
  if (!normalizedIntent) {
    return false;
  }

  if (!targetFile) {
    return true;
  }

  if (taskType === 'non-trivial') {
    return true;
  }

  return containsSignalWord(normalizedIntent, EXPANSION_SIGNALS);
}
function enforceContextBudget(result, maxFiles) {
  const prioritizedGroups = [
    'primaryTargets',
    'relatedTests',
    'styleFiles',
    'sharedAbstractions',
    'analogFiles',
  ];
  const kept = new Set();

  for (const group of prioritizedGroups) {
    const nextItems = [];
    for (const item of result[group] ?? []) {
      if (kept.size >= maxFiles) {
        break;
      }
      if (kept.has(item)) {
        continue;
      }
      kept.add(item);
      nextItems.push(item);
    }
    result[group] = nextItems;
    result.explanations[group] = (result.explanations[group] ?? [])
      .filter((entry) => nextItems.includes(entry.filePath));
  }
}

function addExplainedFile(result, group, filePath, reason) {
  if (!result[group].includes(filePath)) {
    result[group].push(filePath);
  }

  const explanations = result.explanations[group] ?? [];
  const existing = explanations.find((entry) => entry.filePath === filePath);
  if (!existing) {
    explanations.push({ filePath, reason });
    result.explanations[group] = explanations;
    return;
  }

  if (!existing.reason.includes(reason)) {
    existing.reason = `${existing.reason}; ${reason}`;
  }
}

function shouldLoadAnalogArtifacts({
  result,
  taskType = 'simple',
  targetFile = null,
  maxFiles = 5,
  queryWasUsed = false,
  preferLocalizedDirectContext = false,
} = {}) {
  const selectedCount = countSelectedFiles(result);
  if (selectedCount >= maxFiles) {
    return false;
  }

  if (preferLocalizedDirectContext) {
    return false;
  }

  if (
    taskType === 'trivial'
    && targetFile
    && !queryWasUsed
    && (result.relatedTests?.length ?? 0) > 0
  ) {
    return false;
  }

  return true;
}

function shouldPreferLocalizedDirectTargetContext({
  result,
  taskType = 'simple',
  targetFile = null,
  queryWasUsed = false,
} = {}) {
  if (queryWasUsed || !targetFile) {
    return false;
  }

  if (taskType !== 'simple' && taskType !== 'trivial') {
    return false;
  }

  return isTestLikeFile(targetFile)
    || (result.relatedTests?.length ?? 0) > 0;
}

function countSelectedFiles(result) {
  const selected = new Set();
  for (const group of ['primaryTargets', 'relatedTests', 'styleFiles', 'sharedAbstractions', 'analogFiles']) {
    for (const filePath of result[group] ?? []) {
      selected.add(filePath);
    }
  }
  return selected.size;
}

function buildQueryReason(queryResult) {
  const reasons = queryResult.reasons ?? [];
  if (reasons.length === 0) {
    return 'query match';
  }
  return `query match: ${reasons.join(', ')}`;
}

function includeDirectTestTargets(result) {
  for (const primaryTarget of result.primaryTargets ?? []) {
    if (!isTestLikeFile(primaryTarget)) {
      continue;
    }
    addExplainedFile(result, 'relatedTests', primaryTarget, `direct test target ${primaryTarget}`);
  }
}

function isTestLikeFile(filePath) {
  return /\.(test|spec)\.[a-z0-9]+$/i.test(filePath)
    || /(^|\/)(?:__tests__|tests?|specs?)\//i.test(filePath);
}
