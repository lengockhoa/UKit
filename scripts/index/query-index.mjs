#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  queryCodeIndex,
} from '../../src/index/queryIndex.js';
import {
  buildCodeIndex,
  buildDerivedIndexArtifacts,
  inspectIndexStaleness,
  isIndexStale,
  mapLimit,
  INDEX_IO_CONCURRENCY,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
} from '../../src/index/buildIndex.js';
import { splitPathList } from '../../template_project/.claude/ukit/index/lib/kit.mjs';
import { parseIndexArgs, QUERY_FLAG_DEFINITIONS } from '../../src/cli/commands/indexArgs.js';

// A reader that stops early (`| head`) closes the pipe: that ends the run, it is not a crash.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
  process.exit(process.exitCode ?? 0);
});

async function main() {
  const args = process.argv.slice(2);
  const { value: rootArg, args: afterRootArgs } = extractFlagValue(args, '--root');
  const { value: changedArg, args: remainingArgs } = extractFlagValue(afterRootArgs, '--changed');
  const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();
  const changedFiles = splitPathList(changedArg, rootDir);

  const { tokens, flags } = parseIndexArgs(remainingArgs, QUERY_FLAG_DEFINITIONS);
  const query = tokens.join(' ').trim();
  if (!query) {
    console.error('Usage: yarn index:query -- "<error|symbol|path>" [--limit N] [--changed fileA,fileB]');
    process.exitCode = 1;
    return;
  }

  const stale = await isIndexStale({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS });
  if (stale) {
    // One enumeration serves the readability check and the rebuild.
    const { snapshot } = await inspectIndexStaleness({ rootDir, maxAgeMs: 0 });
    const unreadable = await collectUnreadableFiles(rootDir, snapshot?.files ?? []);
    for (const filePath of unreadable) {
      console.error(`[index:query] skipped unreadable file: ${filePath}`);
    }
    await buildCodeIndex({ rootDir, discoverySnapshot: snapshot });
    await buildDerivedIndexArtifacts(rootDir);
  }

  const limit = Number.parseInt(flags.get('--limit') ?? '5', 10);
  const results = await queryCodeIndex({
    rootDir,
    query,
    limit: limit > 0 ? limit : 5,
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

// The parse worker inside buildCodeIndex skips files it cannot read; the CLI
// surfaces them so a partial index is never silent.
async function collectUnreadableFiles(rootDir, entries) {
  const unreadable = await mapLimit(entries, INDEX_IO_CONCURRENCY, async (entry) => {
    try {
      await fs.access(entry.absolutePath, fs.constants.R_OK);
      return null;
    } catch {
      return path.relative(rootDir, entry.absolutePath).split(path.sep).join('/');
    }
  });
  return unreadable.filter(Boolean).sort();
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

try {
  await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
