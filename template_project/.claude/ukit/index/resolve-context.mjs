#!/usr/bin/env node
import path from 'node:path';
import crypto from 'node:crypto';
import * as indexCore from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';

const {
  resolveContext,
  buildCodeIndex,
  getFileOutline,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} = indexCore;
const CONTEXT_DISPLAY_LIMIT = 2;
const CONTEXT_REASON_LIMIT = 2;
const OUTLINE_TOP_FILES_LIMIT = 3;
const OUTLINE_SYMBOLS_LIMIT = 12;

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const targetFile = readFlagValue(args, '--target');
const taskType = readFlagValue(args, '--type');
const showOutline = !args.includes('--no-outline');
const intent = collectPositionalArgs(args, ['--root', '--target', '--type']);
const effectiveIntent = deriveHelperIntent({ intent, targetFile });

if (!intent && !targetFile) {
  console.error('Usage: node .claude/ukit/index/resolve-context.mjs "<intent>" [--target <file>] [--type trivial|simple|non-trivial]');
  process.exitCode = 1;
} else try {
  const indexGeneratedAtMs = await ensureFreshIndex({
    rootDir,
    logPrefix: 'context',
  });
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'resolve-context-cache.json');
  const requestKey = buildRequestKey({
    indexGeneratedAtMs,
    intent: effectiveIntent,
    targetFile,
    taskType,
  });
  const cached = await readRecentCacheEntry(cachePath, requestKey, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch: true,
  });
  const computedResult = cached?.result
    ?? await resolveContext({ rootDir, intent: effectiveIntent, targetFile, taskType });
  const result = expandHelperContext(computedResult);

  if (!cached) {
    await writeRecentCacheEntry(cachePath, {
      requestKey,
      updatedAt: Date.now(),
      result,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  await printContextResult(result, { rootDir, showOutline });
  if (targetFile) await printEditHint({ rootDir, targetFile, intent });
}

catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}

// Computed after (never inside) the result cache so memory edits are never stale.
async function printEditHint({ rootDir, targetFile, intent }) {
  try {
    const { editHintFor } = await import('../runtime/memory-lanes.mjs');
    let target = targetFile;
    if (path.isAbsolute(target)) {
      target = path.relative(path.resolve(rootDir), target).split(path.sep).join('/');
      if (!target || target.startsWith('..') || path.isAbsolute(target)) return; // outside the project: silent
    }
    const hint = await editHintFor({ projectRoot: rootDir, target, query: intent, capture: true });
    if (hint.text) console.log(hint.text);
  } catch {
    // Hints are advisory; never fail the helper.
  }
}

async function ensureFreshIndex({ rootDir, logPrefix }) {
  if (typeof indexCore.ensureIndexFresh === 'function') {
    return indexCore.ensureIndexFresh({ rootDir, logPrefix });
  }
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = lastRefreshMs === null
    ? true
    : typeof indexCore.isIndexStale === 'function'
      ? await indexCore.isIndexStale({
          rootDir,
          maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS,
          now: Date.now(),
          generatedAtMs: lastRefreshMs,
        })
      : (Date.now() - lastRefreshMs) > DEFAULT_INDEX_CACHE_MAX_AGE_MS;
  if (!stale) return lastRefreshMs;
  const summary = await buildCodeIndex({ rootDir });
  // Prefer the build's own generatedAtMs; only re-read when the stubbed
  // build didn't report one (keeps generatedAt call count at 1).
  return Number.isFinite(summary?.generatedAtMs)
    ? summary.generatedAtMs
    : getIndexArtifactGeneratedAt({ rootDir });
}

function getRootDir(argv) {
  const value = readFlagValue(argv, '--root');
  return value ? path.resolve(value) : process.cwd();
}

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  // A `--flag` token is never a value for the previous flag (same guard as verify-context).
  if (exact >= 0 && argv[exact + 1] && !argv[exact + 1].startsWith('--')) return argv[exact + 1];
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}

function collectPositionalArgs(argv, flagsWithValues = []) {
  return argv
    .filter((arg, index) => !isFlagOrValue(argv, index, flagsWithValues))
    .join(' ')
    .trim();
}

function isFlagOrValue(argv, index, flagsWithValues = []) {
  const arg = argv[index];
  if (!arg.startsWith('--')) {
    const prev = argv[index - 1];
    return Boolean(prev && flagsWithValues.includes(prev));
  }
  // An intent may itself start with `--` (e.g. "--max-old-space-size exceeded");
  // a real flag is `--name` or `--name=value`, nothing else.
  return /^--[\w-]*(=|$)/.test(arg);
}

function buildRequestKey({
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

function buildCompactMachineKey(prefix, payload) {
  return `${prefix}:${stableMachineDigest(payload)}`;
}

function stableMachineDigest(payload) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
}

function deriveHelperIntent({ intent = '', targetFile = null } = {}) {
  const normalizedIntent = String(intent || '').trim();
  if (normalizedIntent) {
    return normalizedIntent;
  }

  const normalizedTarget = String(targetFile || '').trim();
  if (!normalizedTarget) {
    return '';
  }

  if (/^docs\//i.test(normalizedTarget)) {
    return `update docs for ${normalizedTarget}`;
  }

  return `work on ${normalizedTarget}`;
}

function expandHelperContext(contextResult) {
  if (!contextResult) {
    return contextResult;
  }

  const directTests = (contextResult.primaryTargets ?? []).filter(isTestLikeFile);
  if (directTests.length === 0) {
    return contextResult;
  }

  const relatedTests = unique([
    ...(contextResult.relatedTests ?? []),
    ...directTests,
  ]);
  const relatedTestExplanations = mergeRelatedTestExplanations(
    contextResult.explanations?.relatedTests ?? [],
    directTests,
  );

  return {
    ...contextResult,
    relatedTests,
    explanations: {
      ...(contextResult.explanations ?? {}),
      relatedTests: relatedTestExplanations,
    },
  };
}

function mergeRelatedTestExplanations(existingExplanations = [], directTests = []) {
  const next = [...existingExplanations];

  for (const filePath of directTests) {
    const existing = next.find((entry) => entry.filePath === filePath);
    const reason = `direct test target ${filePath}`;
    if (!existing) {
      next.push({ filePath, reason });
      continue;
    }
    if (!String(existing.reason || '').includes(reason)) {
      existing.reason = existing.reason
        ? `${existing.reason}; ${reason}`
        : reason;
    }
  }

  return next;
}

function isTestLikeFile(filePath) {
  return /\.(test|spec)\.[a-z0-9]+$/i.test(filePath)
    || /(^|\/)(?:__tests__|tests?|specs?)\//i.test(filePath);
}

function unique(values = []) {
  return [...new Set(values.filter(Boolean))];
}

async function printContextResult(result, { rootDir, showOutline } = {}) {
  console.log('[ukit:context]');
  console.log(`taskType: ${result.taskType}`);
  console.log(`budget: ${result.contextBudget.minFiles}-${result.contextBudget.maxFiles} files`);
  printContextGroup('primaryTargets', result.primaryTargets, result.explanations?.primaryTargets);
  if (showOutline) {
    for (const filePath of (result.primaryTargets ?? []).slice(0, OUTLINE_TOP_FILES_LIMIT)) {
      await printOutlineForFile(rootDir, filePath);
    }
  }
  printContextGroup('sharedAbstractions', result.sharedAbstractions, result.explanations?.sharedAbstractions);
  printContextGroup('analogFiles', result.analogFiles, result.explanations?.analogFiles);
  printContextGroup('relatedTests', result.relatedTests, result.explanations?.relatedTests);
  printContextGroup('styleFiles', result.styleFiles, result.explanations?.styleFiles);
}

async function printOutlineForFile(root, filePath) {
  if (typeof getFileOutline !== 'function') {
    return;
  }
  const outline = await getFileOutline({ rootDir: root, filePath, limit: Infinity });
  if (outline.length === 0) {
    return;
  }

  const shown = outline.slice(0, OUTLINE_SYMBOLS_LIMIT);
  const remaining = outline.length - shown.length;
  const labels = shown.map((item) => String(item.line));
  if (remaining > 0) {
    labels.push(`+${remaining}`);
  }
  const labelWidth = Math.max(...labels.map((label) => label.length)) + 1;

  console.log('   outline:');
  for (const item of shown) {
    console.log(`   ${String(item.line).padStart(labelWidth)}: ${item.signature ?? item.name}`);
  }
  if (remaining > 0) {
    console.log(`   ${`+${remaining}`.padStart(labelWidth)} more symbols`);
  }
}

function printContextGroup(label, filePaths = [], explanations = []) {
  console.log(`${label}: ${formatCompactDisplayList(filePaths)}`);

  const normalizedExplanations = uniqueContextExplanations(explanations);
  for (const item of normalizedExplanations.slice(0, CONTEXT_REASON_LIMIT)) {
    console.log(`  - ${item.filePath}: ${item.reason}`);
  }

  const remainingReasonCount = normalizedExplanations.length - Math.min(normalizedExplanations.length, CONTEXT_REASON_LIMIT);
  if (remainingReasonCount > 0) {
    console.log(`  - +${remainingReasonCount} more reasons`);
  }
}

function formatCompactDisplayList(values = [], limit = CONTEXT_DISPLAY_LIMIT) {
  const normalized = [...new Set((values ?? []).filter(Boolean))];
  if (normalized.length === 0) {
    return 'none';
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join(', ')}, +${remaining} more`
    : shown.join(', ');
}

function uniqueContextExplanations(explanations = []) {
  const seen = new Set();
  const unique = [];

  for (const item of explanations ?? []) {
    const filePath = String(item?.filePath ?? '').trim();
    const reason = String(item?.reason ?? '').trim();
    if (!filePath && !reason) {
      continue;
    }

    const key = `${filePath}::${reason}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    unique.push({ filePath, reason });
  }

  return unique;
}
