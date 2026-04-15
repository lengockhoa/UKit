#!/usr/bin/env node
import path from 'node:path';
import {
  triageBug,
  buildCodeIndex,
  isIndexStale,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} from './lib/index-core.mjs';

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const signature = args.filter((arg) => !arg.startsWith('--')).join(' ').trim();

if (!signature) {
  console.error('Usage: node .claude/ukit/index/triage.mjs "<error signature>"');
  process.exitCode = 1;
} else {
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = await isIndexStale({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS });
  if (stale) {
    await buildCodeIndex({ rootDir });
    if (lastRefreshMs !== null) {
      console.log(`[ukit:bug:triage] stale index refreshed (last=${new Date(lastRefreshMs).toISOString()})`);
    } else {
      console.log('[ukit:bug:triage] stale index refreshed (no previous cache timestamp)');
    }
  }

  const result = await triageBug({ rootDir, signature });
  console.log('[ukit:bug:triage]');
  console.log(`lane: ${result.lane}`);
  console.log(`confidence: ${result.confidence.toFixed(2)}`);
  console.log(`signature: ${result.signature}`);
  console.log(`suspects: ${result.suspectFiles.join(', ') || 'none'}`);
  console.log(`analogs: ${result.analogFiles.join(', ') || 'none'}`);
  console.log(`test: ${result.recommendedTestCommand}`);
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
