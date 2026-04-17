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
  queryCodeIndex,
  buildCodeIndex,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} = indexCore;

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const limitArg = readFlagValue(args, '--limit');
const limit = Number.parseInt(limitArg ?? '5', 10);
const query = collectPositionalArgs(args, ['--root', '--limit']);

if (!query) {
  console.error('Usage: node .claude/ukit/index/query-index.mjs "<error|symbol|path>"');
  process.exitCode = 1;
} else {
  const indexGeneratedAtMs = await ensureFreshIndex({ rootDir, logPrefix: 'index:query' });
  const effectiveLimit = Number.isNaN(limit) ? 5 : limit;
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'query-index-cache.json');
  const requestKey = buildQueryRequestKey({
    indexGeneratedAtMs,
    query,
    limit: effectiveLimit,
  });
  const cached = await readRecentCacheEntry(cachePath, requestKey, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch: true,
  });
  const results = cached?.result
    ?? await queryCodeIndex({
      rootDir,
      query,
      limit: effectiveLimit,
    });

  if (!cached) {
    await writeRecentCacheEntry(cachePath, {
      requestKey,
      updatedAt: Date.now(),
      result: results,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  if (results.length === 0) {
    console.log('[ukit:index:query] no matches');
  } else {
    console.log(`[ukit:index:query] top ${results.length} matches for: ${query}`);
    for (const [idx, item] of results.entries()) {
      console.log(`${idx + 1}. ${item.filePath} (score=${item.score})`);
      if ((item.tests ?? []).length > 0) {
        console.log(`   tests: ${item.tests.slice(0, 2).join(', ')}`);
      }
      if ((item.reasons ?? []).length > 0) {
        console.log(`   reasons: ${item.reasons.join(', ')}`);
      }
    }
  }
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

function buildQueryRequestKey({
  indexGeneratedAtMs = null,
  query = '',
  limit = 5,
} = {}) {
  return buildCompactMachineKey('query-v1', {
    indexGeneratedAtMs,
    query: String(query || '').trim(),
    limit: Number(limit),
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
