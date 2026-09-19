#!/usr/bin/env node
import path from 'node:path';

import {
  queryCodeIndex,
} from '../../src/index/queryIndex.js';
import {
  buildCodeIndex,
  buildDerivedIndexArtifacts,
  isIndexStale,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
} from '../../src/index/buildIndex.js';
import { parseIndexArgs, QUERY_FLAG_DEFINITIONS } from '../../src/cli/commands/indexArgs.js';

const args = process.argv.slice(2);
const { value: rootArg, args: afterRootArgs } = extractFlagValue(args, '--root');
const { value: changedArg, args: remainingArgs } = extractFlagValue(afterRootArgs, '--changed');
const changedFiles = changedArg
  ? changedArg.split(',').map((item) => item.trim()).filter(Boolean)
  : [];
const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();

const { tokens, flags } = parseIndexArgs(remainingArgs, QUERY_FLAG_DEFINITIONS);
const query = tokens.join(' ').trim();
if (!query) {
  console.error('Usage: yarn index:query -- "<error|symbol|path>" [--limit N] [--changed fileA,fileB]');
  process.exitCode = 1;
} else {
  const stale = await isIndexStale({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS });
  if (stale) {
    await buildCodeIndex({ rootDir });
    await buildDerivedIndexArtifacts(rootDir);
  }

  const limit = Number.parseInt(flags.get('--limit') ?? '5', 10);
  const results = await queryCodeIndex({
    rootDir,
    query,
    limit: Number.isNaN(limit) ? 5 : limit,
  });

  if (changedFiles.length > 0) {
    console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
  }

  if (results.length === 0) {
    console.log('[index:query] no matches');
  } else {
    console.log(`[index:query] top ${results.length} matches for: ${query}`);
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

function extractFlagValue(argv, flag) {
  let value = null;
  const nextArgs = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === flag) {
      if (value !== null) {
        nextArgs.push(arg);
        continue;
      }
      const maybeValue = argv[i + 1];
      if (!maybeValue || maybeValue.startsWith('--')) {
        throw new Error(`Missing value for ${flag}.`);
      }
      value = maybeValue;
      i += 1;
      continue;
    }

    if (arg.startsWith(`${flag}=`)) {
      if (value === null) {
        value = arg.slice(flag.length + 1);
        continue;
      }
    }

    nextArgs.push(arg);
  }

  return { value, args: nextArgs };
}
