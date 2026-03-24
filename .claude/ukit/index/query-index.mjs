#!/usr/bin/env node
import path from 'node:path';
import {
  queryCodeIndex,
  buildCodeIndex,
  isIndexStale,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} from './lib/index-core.mjs';

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const limitArg = readFlagValue(args, '--limit');
const limit = Number.parseInt(limitArg ?? '5', 10);
const query = args.filter((arg) => !arg.startsWith('--')).join(' ').trim();

if (!query) {
  console.error('Usage: node .claude/ukit/index/query-index.mjs "<error|symbol|path>"');
  process.exitCode = 1;
} else {
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = await isIndexStale({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS });
  if (stale) {
    await buildCodeIndex({ rootDir });
    if (lastRefreshMs !== null) {
      console.log(`[ukit:index:query] stale index refreshed (last=${new Date(lastRefreshMs).toISOString()})`);
    } else {
      console.log('[ukit:index:query] stale index refreshed (no previous cache timestamp)');
    }
  }

  const results = await queryCodeIndex({
    rootDir,
    query,
    limit: Number.isNaN(limit) ? 5 : limit,
  });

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
