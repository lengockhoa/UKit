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
  getFileOutline,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} = indexCore;

const OUTLINE_TOP_FILES_LIMIT = 3;
const OUTLINE_SYMBOLS_LIMIT = 12;

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const limitArg = readFlagValue(args, '--limit');
const limit = Number.parseInt(limitArg ?? '5', 10);
const showOutline = !args.includes('--no-outline');
const query = collectPositionalArgs(args, ['--no-outline']);

if (!query) {
  console.error('Usage: node .claude/ukit/index/query-index.mjs "<error|symbol|path>"');
  process.exitCode = 1;
} else try {
  const indexGeneratedAtMs = await ensureFreshIndex({ rootDir, logPrefix: 'index:query' });
  const effectiveLimit = Number.isNaN(limit) ? 5 : limit;
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'query-index-cache.json');
  const requestKey = buildQueryRequestKey({
    indexGeneratedAtMs,
    query,
    limit: effectiveLimit,
    showOutline,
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
      if (showOutline && idx < OUTLINE_TOP_FILES_LIMIT) {
        await printOutlineForFile(rootDir, item.filePath);
      }
    }
  }
}

catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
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

async function ensureFreshIndex({ rootDir, logPrefix }) {
  if (typeof indexCore.ensureIndexFresh === 'function') {
    return indexCore.ensureIndexFresh({ rootDir, logPrefix });
  }
  // Fallback for stubbed/legacy index-cores (tests inject minimal modules).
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

function buildQueryRequestKey({
  indexGeneratedAtMs = null,
  query = '',
  limit = 5,
  showOutline = true,
} = {}) {
  return buildCompactMachineKey('query-v2', {
    indexGeneratedAtMs,
    query: String(query || '').trim(),
    limit: Number(limit),
    showOutline: Boolean(showOutline),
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
  if (exact >= 0 && argv[exact + 1] && !argv[exact + 1].startsWith('--')) {
    return argv[exact + 1];
  }
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}

function collectPositionalArgs(argv, booleanFlags = []) {
  return argv
    .filter((arg, index) => !isFlagOrValue(argv, index, booleanFlags))
    .join(' ')
    .trim();
}

function isFlagOrValue(argv, index, booleanFlags = []) {
  const arg = argv[index];
  if (!arg.startsWith('--')) {
    const prev = argv[index - 1];
    // A bare token following a `--flag` is that flag's value — the previous
    // parser let unknown flags (e.g. `--foo bar`) leak `bar` into the query.
    // Boolean flags (`--no-outline`) and `--flag=value` forms consume nothing.
    if (!prev || !prev.startsWith('--')) return false;
    if (booleanFlags.includes(prev) || prev.includes('=')) return false;
    return true;
  }
  return true;
}
