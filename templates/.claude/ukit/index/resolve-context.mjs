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
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} = indexCore;

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const targetFile = readFlagValue(args, '--target');
const taskType = readFlagValue(args, '--type');
const intent = collectPositionalArgs(args, ['--root', '--target', '--type']);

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
    ? true
    : typeof indexCore.isIndexStale === 'function'
      ? await indexCore.isIndexStale({
          rootDir,
          maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS,
          now: Date.now(),
          generatedAtMs: lastRefreshMs,
        })
      : (Date.now() - lastRefreshMs) > DEFAULT_INDEX_CACHE_MAX_AGE_MS;

  if (!stale) {
    return lastRefreshMs;
  }

  const summary = await buildCodeIndex({ rootDir });
  if (lastRefreshMs !== null) {
    console.log(`[ukit:${logPrefix}] stale index refreshed (last=${new Date(lastRefreshMs).toISOString()})`);
  } else {
    console.log(`[ukit:${logPrefix}] stale index refreshed (no previous cache timestamp)`);
  }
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
  if (exact >= 0 && argv[exact + 1]) return argv[exact + 1];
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
  return true;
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
