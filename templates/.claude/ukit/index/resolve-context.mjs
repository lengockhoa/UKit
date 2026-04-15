#!/usr/bin/env node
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

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const targetFile = readFlagValue(args, '--target');
const taskType = readFlagValue(args, '--type');
const intent = args.filter((arg) => !arg.startsWith('--')).join(' ').trim();

if (!intent && !targetFile) {
  console.error('Usage: node .claude/ukit/index/resolve-context.mjs "<intent>" [--target <file>] [--type trivial|simple|non-trivial]');
  process.exitCode = 1;
} else {
  const indexGeneratedAtMs = await ensureFreshIndex({
    rootDir,
    logPrefix: 'context',
  });
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'resolve-context-cache.json');
  const requestKey = buildRequestKey({
    indexGeneratedAtMs,
    intent,
    targetFile,
    taskType,
  });
  const cached = await readRecentCacheEntry(cachePath, requestKey, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch: true,
  });
  const result = cached?.result
    ?? await resolveContext({ rootDir, intent, targetFile, taskType });

  if (!cached) {
    await writeRecentCacheEntry(cachePath, {
      requestKey,
      indexGeneratedAtMs,
      updatedAt: Date.now(),
      result,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  printContextResult(result);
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

function buildRequestKey({
  indexGeneratedAtMs = null,
  intent = '',
  targetFile = null,
  taskType = null,
} = {}) {
  return JSON.stringify({
    indexGeneratedAtMs,
    intent: String(intent || '').trim(),
    targetFile: String(targetFile || '').trim(),
    taskType: String(taskType || '').trim(),
  });
}

function printContextResult(result) {
  console.log('[ukit:context]');
  console.log(`taskType: ${result.taskType}`);
  console.log(`budget: ${result.contextBudget.minFiles}-${result.contextBudget.maxFiles} files`);
  printContextGroup('primaryTargets', result.primaryTargets, result.explanations?.primaryTargets);
  printContextGroup('sharedAbstractions', result.sharedAbstractions, result.explanations?.sharedAbstractions);
  printContextGroup('analogFiles', result.analogFiles, result.explanations?.analogFiles);
  printContextGroup('relatedTests', result.relatedTests, result.explanations?.relatedTests);
  printContextGroup('styleFiles', result.styleFiles, result.explanations?.styleFiles);
}

function printContextGroup(label, filePaths = [], explanations = []) {
  console.log(`${label}: ${filePaths.join(', ') || 'none'}`);
  for (const item of explanations ?? []) {
    console.log(`  - ${item.filePath}: ${item.reason}`);
  }
}
