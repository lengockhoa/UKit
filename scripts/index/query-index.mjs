#!/usr/bin/env node
import path from 'node:path';

import { queryCodeIndex } from '../../src/index/queryIndex.js';

const args = process.argv.slice(2);
const rootArg = readFlagValue(args, '--root');
const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();
const limit = Number.parseInt(readFlagValue(args, '--limit') ?? '5', 10);

const query = args.filter((arg) => !arg.startsWith('--')).join(' ').trim();
if (!query) {
  console.error('Usage: yarn index:query -- "<error|symbol|path>"');
  process.exitCode = 1;
} else {
  const results = await queryCodeIndex({ rootDir, query, limit: Number.isNaN(limit) ? 5 : limit });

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

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1]) {
    return argv[exact + 1];
  }

  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  if (withEquals) {
    return withEquals.slice(flag.length + 1);
  }

  return null;
}
